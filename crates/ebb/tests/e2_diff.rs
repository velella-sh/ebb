//! Replays what TypeScript answered (`rust/record-e2.mjs`). `EBB_E2_CASES` names a larger recording.

use serde_json::{Value, json};
use velella_ebb::data::loader::DataLoader;
use velella_ebb::data_bundle::{
    BuildOptions, build_data_bundle, canonical_json, data_bundle_integrity_problems,
    data_bundle_shape_problems, serialize_data_bundle, sha256_hex,
};
use velella_ebb::data_release_log::{NewReleaseLogEntry, append_release_log, verify_release_log};
use velella_ebb::data_source::{DataSourceOptions, resolve_active_data_sync};
use velella_ebb::data_update::delta::create_data_delta;
use velella_ebb::data_update::rule_output::rule_output;
use velella_ebb::errors::EbbError;
use velella_ebb::registry::{deadline_for_version, legacy_rule, registry_v2_issues};
use velella_ebb::{lookup, release_history, release_metadata, site_routes};

fn answer(function: &str, args: &[Value]) -> Result<Value, EbbError> {
    let text = |i: usize| args[i].as_str().unwrap_or_default();
    Ok(match function {
        "issues" => json!(registry_v2_issues(&args[0])),
        "legacy" => legacy_rule(&args[0])?,
        "output" => rule_output(&args[0]),
        "deadline" => {
            let rule = serde_json::from_value(args[0].clone()).expect("a valid rule");
            json!(deadline_for_version(&rule, text(1)))
        }
        "canonical" => json!(canonical_json(&args[0])?),
        "shape" => json!(data_bundle_shape_problems(&args[0])),
        "integrity" => json!(data_bundle_integrity_problems(&args[0])),
        "delta" => json!(create_data_delta(
            text(0).as_bytes(),
            text(1).as_bytes(),
            "s",
            br#"{"synthetic":true}"#
        )?),
        "append" => {
            let field = |key: &str| args[1][key].as_str().unwrap_or_default().to_owned();
            let next = NewReleaseLogEntry {
                version: field("version"),
                content_digest: field("contentDigest"),
                bundle_sha256: field("bundleSha256"),
                created_at: field("createdAt"),
            };
            json!(append_release_log(text(0), &next)?)
        }
        "log" => json!(verify_release_log(text(0))?),
        "url" => json!(site_routes::canonical_rule_url(text(0))),
        "bundle" => {
            let bundle = build_data_bundle(&BuildOptions {
                root: Some(concat!(env!("CARGO_MANIFEST_DIR"), "/../..").to_owned()),
                created_at: args[0]["createdAt"].as_str().unwrap().to_owned(),
                minimum_ebb_version: args[0]["minimumEbbVersion"].as_str().unwrap().to_owned(),
                ..BuildOptions::default()
            })?;
            json!(sha256_hex(serialize_data_bundle(&bundle)?))
        }
        "owners" => {
            let options = DataSourceOptions {
                pinned_version: Some("bundled".to_owned()),
                ..DataSourceOptions::default()
            };
            json!(resolve_active_data_sync(&options)?.registry_owners(text(0)))
        }
        "history" => Value::Object(release_history::release_history_for(Some(text(0)), None)),
        "metadata" => release_metadata::release_metadata(text(0), text(1), Some("2026-06-01"))?,
        "lookup" => {
            let version = args.get(1).and_then(Value::as_str);
            json!(lookup::render_lookup_text(&lookup::lookup_product(
                text(0),
                version
            )?))
        }
        other => panic!("unknown function {other}"),
    })
}

/// Where two answers first disagree.
fn first_difference(expected: &Value, found: &Value) -> String {
    match (expected, found) {
        (Value::Array(a), Value::Array(b)) if a.len() == b.len() => {
            let (a, b) = a.iter().zip(b).find(|(a, b)| a != b).expect("they differ");
            first_difference(a, b)
        }
        (Value::Object(a), Value::Object(b)) if a.keys().eq(b.keys()) => {
            let key = a
                .keys()
                .find(|key| a[*key] != b[*key])
                .expect("they differ");
            format!("{key}.{}", first_difference(&a[key], &b[key]))
        }
        _ => format!("\n  TypeScript: {expected}\n  Rust:       {found}"),
    }
}

#[test]
fn matches_typescript() {
    let path = std::env::var("EBB_E2_CASES").unwrap_or_else(|_| {
        concat!(env!("CARGO_MANIFEST_DIR"), "/tests/fixtures/e2.jsonl").to_owned()
    });
    // `lookup` reads the active data: keep it to the bundled data.
    velella_ebb::data_source::configure_active_data(DataSourceOptions {
        pinned_version: Some("bundled".to_owned()),
        ..DataSourceOptions::default()
    });
    let recording = std::fs::read_to_string(path).unwrap();
    let mut differences = Vec::new();
    let mut total = 0;
    for line in recording.lines() {
        let case: Value = serde_json::from_str(line).unwrap();
        let function = case["fn"].as_str().unwrap();
        total += 1;
        let found = answer(function, case["args"].as_array().unwrap());
        let same = match (&found, case["error"].as_str()) {
            (Ok(value), None) => *value == case["ok"],
            (Err(error), Some(expected)) => error.message == expected,
            _ => false,
        };
        if !same {
            let found = match found {
                Ok(value) => json!({ "ok": value }),
                Err(error) => json!({ "error": error.message }),
            };
            let expected = case
                .get("error")
                .map_or_else(|| json!({ "ok": case["ok"] }), |e| json!({ "error": e }));
            differences.push(format!(
                "{function}: {}",
                first_difference(&expected, &found)
            ));
        }
    }
    assert!(total > 300);
    assert!(
        differences.is_empty(),
        "{} of {total} differ:\n{}",
        differences.len(),
        differences
            .iter()
            .take(8)
            .map(|d| d.chars().take(700).collect::<String>())
            .collect::<Vec<_>>()
            .join("\n")
    );
}
