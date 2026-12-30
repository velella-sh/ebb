//! Replays what TypeScript answered (`rust/record-e3.mjs`). `EBB_E3_CASES` names a larger recording.
//! Answers are compared as JSON text, so key order counts.

use std::sync::Arc;

use serde_json::{Value, json};
use velella_ebb::as_of::{apply_as_of, as_of};
use velella_ebb::check_all_core::check_all;
use velella_ebb::check_core::{CheckOptions, check, check_range};
use velella_ebb::create::{EcosystemInput, create_ebb};
use velella_ebb::data::load::set_data_loader;
use velella_ebb::data::loader::DataLoader;
use velella_ebb::data_bundle::sha256_hex;
use velella_ebb::data_source::{DataSourceOptions, configure_active_data};
use velella_ebb::errors::{EbbError, EbbErrorCode};
use velella_ebb::rule_match::{Rule, rule_covers, rule_covers_range};
use velella_ebb::types::registry::LifecycleEvent;
use velella_ebb::types::result::CheckAllItem;
use velella_ebb::upcoming::{UpcomingOptions, add_days, add_months, upcoming};
use velella_ebb::{
    confidence, consequences, lookup, min_support, package_maintenance, pick_version, predict,
    replacement, result_compat, rule_versions, rules_for, sources_of, successor_text,
};

/// The rules the committed cases run over.
struct Documents(serde_json::Map<String, Value>);

impl DataLoader for Documents {
    fn read(&self, path: &str) -> Result<Arc<Value>, EbbError> {
        self.0
            .get(path)
            .cloned()
            .map(Arc::new)
            .ok_or_else(|| EbbError::plain(EbbErrorCode::Internal, format!("no {path}")))
    }
}

fn rules(value: &Value) -> Vec<Arc<Rule>> {
    let list = value.as_array().expect("a list of rules");
    list.iter()
        .map(|rule| Rule::from_value(rule).expect("a valid rule"))
        .collect()
}

fn raw(rules: Vec<Arc<Rule>>) -> Value {
    rules.iter().map(|rule| rule.raw.clone()).collect()
}

fn strings(value: &Value) -> Option<Vec<String>> {
    serde_json::from_value(value.clone()).ok()
}

fn answer(function: &str, args: &[Value]) -> Result<Value, EbbError> {
    let text = |i: usize| args[i].as_str().unwrap_or_default();
    let day = |i: usize| args[i].as_str();
    let client = |i: usize| {
        let list = args[i].as_array().expect("rules").clone();
        create_ebb(vec![EcosystemInput::Rules(list)], None)
    };
    Ok(match function {
        "check" => {
            let query = &args[0];
            let options = CheckOptions {
                as_of: query["asOf"].as_str(),
                context: query.get("context"),
                line_states: None,
            };
            check(
                query["purl"].as_str().unwrap(),
                query["version"].as_str(),
                &options,
            )?
        }
        "range" => check_range(text(0), text(1), &CheckOptions::on(day(2)))?,
        "covers" => json!(rule_covers(&*Rule::from_value(&args[0])?, text(1))?),
        "coversRange" => json!(rule_covers_range(&*Rule::from_value(&args[0])?, text(1))?),
        "checkAll" => {
            let items: Vec<CheckAllItem> = serde_json::from_value(args[0].clone()).unwrap();
            check_all(&items, &CheckOptions::default())
        }
        "rulesFor" => raw(rules_for::rules_for(text(0), day(1))?),
        "replacement" => json!(replacement::replacement_for(text(0), text(1))?),
        "replacementDetails" => replacement::replacement_details(text(0), text(1))?,
        "replacements" => json!(replacement::replacements_for(text(0), text(1))?),
        "asOfCheck" => as_of(text(1), Some(rules(&args[0])))?.check(text(2), text(3))?,
        "asOfRules" => json!(as_of(text(1), Some(rules(&args[0])))?.rules_for(text(2), None)?),
        "created" => {
            let options = CheckOptions {
                as_of: day(3),
                context: args.get(4).filter(|context| !context.is_null()),
                line_states: None,
            };
            client(0)?.check(text(1), Some(text(2)), &options)?
        }
        "createdOther" => {
            let client = client(0)?;
            json!([
                client.replacement_for(text(1), text(2))?,
                raw(client.rules_for(text(1), None)?),
                client.loaded_ecosystems,
            ])
        }
        "supported" => {
            let custom = (!args[0].is_null()).then(|| rules(&args[0]));
            pick_version::supported_versions(
                text(1),
                &pick_version::SupportedVersionsOptions {
                    as_of: day(2),
                    rules: custom.as_deref(),
                    lts_only: args[3] == true,
                },
            )?
        }
        "upcoming" => {
            let own = rules(&args[0]);
            let ecosystem = strings(&args[3]["ecosystem"]);
            let purls = strings(&args[3]["purls"]);
            upcoming(&UpcomingOptions {
                within: (!args[2].is_null()).then_some(&args[2]),
                ecosystem: ecosystem.as_deref(),
                purls: purls.as_deref(),
                as_of: day(1),
                rules: Some(&own),
            })?
        }
        "upcomingAll" => upcoming(&UpcomingOptions {
            within: Some(&args[1]),
            as_of: day(0),
            ..UpcomingOptions::default()
        })?,
        "sources" => {
            let custom = (!args[2].is_null()).then(|| rules(&args[2]));
            sources_of::sources_of(
                text(0),
                &sources_of::SourcesOfOptions {
                    as_of: day(1),
                    rules: custom.as_deref(),
                    registries: None,
                },
            )?
        }
        "successor" => json!(successor_text::classify_successor(text(0), text(1))),
        "line" => json!(
            rule_versions::release_line_from_vers(text(0), args[1] == true)?.map(|line| {
                json!({ "id": line.id, "lower": line.lower, "scheme": line.scheme })
            })
        ),
        "lineRange" => json!(rule_versions::rule_covers_line_range(text(0), text(1))?),
        "kubernetes" => json!(rule_versions::kubernetes_rule_version(text(0))),
        "confidence" => json!(confidence::confidence_of(&args[0])),
        "official" => json!(confidence::is_official_source(text(0))),
        "consequences" => json!(consequences::evaluate_rule_consequences(&args[0], day(1))?),
        "legacy" => {
            let event: LifecycleEvent = serde_json::from_value(args[1].clone()).unwrap();
            consequences::legacy_consequence_milestones(
                text(0),
                event,
                day(2),
                day(3),
                args[4].as_array().unwrap(),
                false,
            )?
        }
        "maintenance" => json!(package_maintenance::classify_package_maintenance(
            args[0].as_array().unwrap(),
            day(1)
        )?),
        "addMonths" => json!(add_months(text(0), args[1].as_f64().unwrap())?),
        "addDays" => json!(add_days(text(0), args[1].as_f64().unwrap())?),
        "minSupport" => {
            let days = args[1].as_u64().unwrap() as u32;
            min_support::apply_min_support(&args[0], days, text(2))?
        }
        "applyAsOf" => apply_as_of(&args[0], text(1), Some(&rules(&args[2])))?,
        "predictions" => json!(predict::predictions(text(0))?),
        "predictEol" => json!(predict::predict_eol(text(0), text(1))?),
        "fromLookup" => {
            let found = lookup::lookup_product(text(0), Some(text(1)))?;
            result_compat::from_lookup_product(&found, day(2))?
        }
        other => panic!("unknown function {other}"),
    })
}

/// Puts the pool rules back where the recording names them by place.
fn expand(value: &mut Value, pool: &[Value]) {
    if let Some(place) = value.get("$rule").and_then(Value::as_u64) {
        *value = pool[place as usize].clone();
        return;
    }
    match value {
        Value::Array(items) => items.iter_mut().for_each(|item| expand(item, pool)),
        Value::Object(fields) => fields.values_mut().for_each(|item| expand(item, pool)),
        _ => {}
    }
}

/// Where two texts first differ.
fn around(left: &str, right: &str) -> String {
    let at = left
        .char_indices()
        .zip(right.chars())
        .find(|((_, a), b)| a != b)
        .map_or(left.len().min(right.len()), |((at, _), _)| at);
    let cut = |text: &str| {
        text.chars()
            .skip(text[..at].chars().count().saturating_sub(80))
            .take(240)
            .collect::<String>()
    };
    format!(
        "\n  TypeScript: {}\n  Rust:       {}",
        cut(left),
        cut(right)
    )
}

#[test]
fn matches_typescript() {
    let path = std::env::var("EBB_E3_CASES").unwrap_or_else(|_| {
        concat!(env!("CARGO_MANIFEST_DIR"), "/tests/fixtures/e3.jsonl").to_owned()
    });
    configure_active_data(DataSourceOptions {
        pinned_version: Some("bundled".to_owned()),
        ..DataSourceOptions::default()
    });
    let recording = std::fs::read_to_string(path).unwrap();
    let mut differences = Vec::new();
    let mut total = 0;
    let mut pool: Vec<Value> = Vec::new();
    for line in recording.lines() {
        let mut case: Value = serde_json::from_str(line).unwrap();
        if case["fn"] == "pool" {
            pool = case["args"].as_array().unwrap().clone();
            continue;
        }
        expand(&mut case["args"], &pool);
        let function = case["fn"].as_str().unwrap();
        if function == "loader" {
            if let Some(documents) = case["args"][0].as_object() {
                set_data_loader(Arc::new(Documents(documents.clone())));
            }
            continue;
        }
        total += 1;
        let found = answer(function, case["args"].as_array().unwrap()).map(|v| v.to_string());
        let same = match (&found, case["error"].as_str()) {
            (Ok(value), None) => match case["sha256"].as_str() {
                Some(digest) => sha256_hex(value) == digest,
                None => case["ok"] == value.as_str(),
            },
            (Err(error), Some(expected)) => error.message == expected,
            _ => false,
        };
        if !same {
            let expected = case["error"]
                .as_str()
                .or_else(|| case["ok"].as_str())
                .unwrap_or_default();
            let found = found.unwrap_or_else(|error| format!("error: {}", error.message));
            differences.push((
                function.to_owned(),
                format!("{} {}{}", case["args"], function, around(expected, &found)),
            ));
        }
    }
    assert!(total > 1000, "{total}");
    let mut shown = std::collections::HashMap::new();
    let report: Vec<String> = differences
        .iter()
        .filter(|(function, _)| {
            let count = shown.entry(function.as_str()).or_insert(0);
            *count += 1;
            *count <= 2
        })
        .map(|(_, d)| {
            let (head, tail) = d.split_once('\n').unwrap_or((d, ""));
            format!("{}\n{tail}", head.chars().take(200).collect::<String>())
        })
        .collect();
    let counts: Vec<_> = shown.iter().collect();
    assert!(
        differences.is_empty(),
        "{} of {total} differ {counts:?}:\n{}",
        differences.len(),
        report.join("\n")
    );
}
