//! Replays what TypeScript answered (`rust/record-e4.mjs`). `EBB_E4_CASES` names a larger recording.
//! Answers are compared as JSON text, so key order counts.

use std::collections::HashMap;
use std::sync::Arc;

use indexmap::IndexMap;
use serde_json::{Value, json};
use velella_ebb::compat::{CompatibilityReader, create_compatibility_reader, replay_evidence};
use velella_ebb::data::load::set_data_loader;
use velella_ebb::data::loader::DataLoader;
use velella_ebb::data_bundle::sha256_hex;
use velella_ebb::data_source::{DataSourceOptions, configure_active_data};
use velella_ebb::dependency_graph::{DependencyGraph, open_dependency_graph};
use velella_ebb::dependency_tree::{self, TreeAtDateOptions};
use velella_ebb::errors::{EbbError, EbbErrorCode};
use velella_ebb::rule_match::Rule;
use velella_ebb::types::domain::LifecycleScan;
use velella_ebb::{
    chokepoints, countdown, decision_diff, diff, first_clean_version, forecast, recent, stale,
    timeline,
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

struct Releases<'a>(&'a Value);

impl DependencyGraph for Releases<'_> {
    fn lookup(&self, _purl: &str, _line: &str) -> Result<Option<Value>, EbbError> {
        Ok(None)
    }

    fn has_releases(&self) -> bool {
        true
    }

    fn releases(&self, purl: &str) -> Result<Arc<Vec<Value>>, EbbError> {
        Ok(Arc::new(
            self.0[purl].as_array().cloned().unwrap_or_default(),
        ))
    }
}

fn list(value: &Value) -> &[Value] {
    value.as_array().map_or(&[][..], Vec::as_slice)
}

fn rules(value: &Value) -> Vec<Arc<Rule>> {
    list(value)
        .iter()
        .map(|rule| Rule::from_value(rule).expect("a valid rule"))
        .collect()
}

/// A string or a list of strings.
fn strings(value: &Value) -> Option<Vec<String>> {
    match value {
        Value::Null => None,
        Value::String(text) => Some(vec![text.clone()]),
        list => serde_json::from_value(list.clone()).ok(),
    }
}

fn environment(value: &Value) -> IndexMap<String, String> {
    serde_json::from_value(value.clone()).unwrap_or_default()
}

fn tree_options<'a>(
    options: &'a Value,
    python: &'a IndexMap<String, String>,
) -> TreeAtDateOptions<'a> {
    TreeAtDateOptions {
        as_of: options["asOf"].as_str().unwrap_or_default(),
        range: options["range"].as_str(),
        python_environment: Some(python),
        max_depth: options["maxDepth"].as_f64(),
        max_nodes: options["maxNodes"].as_f64(),
        max_requirements: options["maxRequirements"].as_f64(),
    }
}

fn base64(text: &str) -> Vec<u8> {
    let mut bytes = Vec::new();
    let (mut bits, mut held) = (0_u32, 0);
    for c in text.bytes().filter(|c| *c != b'=') {
        let value = match c {
            b'A'..=b'Z' => c - b'A',
            b'a'..=b'z' => c - b'a' + 26,
            b'0'..=b'9' => c - b'0' + 52,
            b'+' => 62,
            _ => 63,
        };
        bits = (bits << 6) | u32::from(value);
        held += 6;
        if held >= 8 {
            held -= 8;
            bytes.push((bits >> held) as u8);
        }
    }
    bytes
}

type Readers = HashMap<String, CompatibilityReader>;

fn answer(function: &str, args: &[Value], readers: &Readers) -> Result<Value, EbbError> {
    let text = |i: usize| args[i].as_str().unwrap_or_default();
    let day = |i: usize| args[i].as_str();
    let number = |i: usize| args[i].as_f64().unwrap_or_default();
    let limit = |i: usize| args[i].as_u64().map(|n| n as usize);
    let reader = || &readers[text(0)];
    let option = |i: usize| (!args[i].is_null()).then(|| &args[i]);
    Ok(match function {
        "recent" => {
            let a = &args[0];
            let custom = a.get("rules").map(rules);
            let ecosystem = strings(&a["ecosystem"]);
            let purls = strings(&a["purls"]);
            recent::recent(&recent::RecentOptions {
                within: a.get("within"),
                ecosystem: ecosystem.as_deref(),
                purls: purls.as_deref(),
                as_of: a["asOf"].as_str(),
                rules: custom.as_deref(),
            })?
        }
        "stale" => {
            let a = &args[0];
            let custom = a.get("rules").map(rules);
            stale::stale(&stale::StaleOptions {
                older_than: a.get("olderThan"),
                as_of: a["asOf"].as_str(),
                rules: custom.as_deref(),
                registries: a.get("registries").map(list),
                max_review_age_days: a.get("maxReviewAgeDays"),
                soon_within: a.get("soonWithin"),
            })?
        }
        "staleText" => json!([
            stale::format_stale_text(&args[0]),
            stale::format_stale_issue_body(&args[0]),
            stale::format_stale_issue_title(&args[0]),
            stale::stale_badge_endpoint(&args[0]),
        ]),
        "daySpan" => {
            let span = stale::parse_day_span(&args[0], "olderThan", day(1))?;
            let days: Value = serde_json::from_str(&format!("{}", span.days)).unwrap_or_default();
            json!({ "days": days, "span": span.span })
        }
        "staleOn" => json!(stale::stale_on(text(0), number(1))?),
        "forecast" => {
            let scan: LifecycleScan = serde_json::from_value(args[0].clone()).expect("a scan");
            let typed: Vec<_> = rules(&args[1]).iter().map(|r| r.typed.clone()).collect();
            forecast::build_forecast(&scan, &typed, text(2), args[3].as_f64())?
        }
        "forecastText" => json!(forecast::render_forecast_text(&args[0])?),
        "rows" => json!(countdown::build_countdown_rows(
            &args[0],
            number(1),
            limit(2)
        )),
        "upcomingRows" => json!(countdown::build_countdown_rows_from_upcoming(
            list(&args[0]),
            number(1),
            limit(2)
        )),
        "render" => json!(countdown::render_countdown(
            list(&args[0]),
            &countdown::CountdownRenderOptions {
                as_of: args[1]["asOf"].as_str(),
                bar_width: args[1]["barWidth"].as_f64(),
                color: args[1]["color"] == true,
                empty_message: None,
            }
        )),
        "renderJson" => json!(countdown::render_countdown_json(list(&args[0]), number(1))?),
        "countdown" => json!([
            countdown::format_countdown(number(0)),
            countdown::countdown_color(number(0))
        ]),
        "timeline" => {
            let custom = option(3).map(rules);
            let options = timeline::TimelineOptions {
                as_of: day(2),
                rules: custom.as_deref(),
            };
            timeline::timeline(text(0), day(1), &options)?
        }
        "diffRules" => {
            let ecosystem = strings(&args[2]["ecosystem"]).filter(|names| names != &[""]);
            let options = diff::DiffRulesOptions {
                ecosystem: ecosystem.as_deref(),
                ..diff::DiffRulesOptions::default()
            };
            diff::diff_rules(list(&args[0]), list(&args[1]), &options)
        }
        "diffText" => json!([
            diff::format_diff_markdown(&args[0]),
            diff::format_diff_text(&args[0], args[1].as_bool()),
        ]),
        "diff" => diff::diff(
            Some(&args[0]),
            Some(&args[1]),
            &diff::DiffOptions::default(),
        )?,
        "decision" => {
            let a = &args[0];
            decision_diff::decision_diff(&decision_diff::DecisionDiffOptions {
                purl: a["purl"].as_str().unwrap_or_default(),
                version: a["version"].as_str(),
                context: a.get("context"),
                from: a["from"].as_str().unwrap_or_default(),
                to: a["to"].as_str().unwrap_or_default(),
                from_snapshot: &a["snapshots"]["from"],
                to_snapshot: &a["snapshots"]["to"],
                cache_directory: None,
            })?
        }
        "decisionText" => json!(decision_diff::format_decision_diff_text(&args[0])),
        "tree" => {
            let python = environment(&args[2]["pythonEnvironment"]);
            let options = tree_options(&args[2], &python);
            dependency_tree::resolve_tree_at_date(&Releases(&args[0]), text(1), &options)?
        }
        "introducers" => {
            let lines: Vec<_> = list(&args[1])
                .iter()
                .map(|row| {
                    let field = |key: &str| row[key].as_str().unwrap_or_default().to_owned();
                    velella_ebb::line_states::ReleaseLineState {
                        purl: field("purl"),
                        line: field("line"),
                        state: field("state"),
                        date: field("date"),
                        url: field("url"),
                        observed: field("observed"),
                    }
                })
                .collect();
            json!(chokepoints::old_line_introducers(&args[0], &lines))
        }
        "firstClean" => {
            let python = environment(&args[2]["pythonEnvironment"]);
            let options = first_clean_version::FirstCleanVersionOptions {
                dependency: args[2]["dependency"].as_str().unwrap_or_default(),
                tree: tree_options(&args[2], &python),
            };
            first_clean_version::find_first_clean_version(&Releases(&args[0]), text(1), &options)?
        }
        "semverRange" => {
            let cargo = args[1] == true;
            let found = dependency_tree::semver_range::semver_range(text(0), cargo);
            let versions = if cargo {
                [
                    "0.0.1",
                    "0.2.0",
                    "1.0.0",
                    "1.2.3",
                    "2.0.0-rc.1",
                    "2.0.0",
                    "10.0.0+x",
                ]
            } else {
                [
                    "0.0.1",
                    "0.2.0",
                    "1.0.0",
                    "1.2.3",
                    "2.0.0-rc.1",
                    "2.0.0",
                    "10.0.0+x",
                ]
            };
            json!(found.map(|matches| {
                versions
                    .iter()
                    .chain(&["1.2.3-a", "0.0.0", "3.0.0"])
                    .map(|v| matches(v))
                    .collect::<Vec<_>>()
            }))
        }
        "marker" => json!(dependency_tree::python::python_marker(
            text(0),
            &environment(&args[1])
        )),
        "graph" => {
            let found = open_dependency_graph(base64(text(0)))?;
            let line = found.lookup(text(1), text(2))?;
            let releases = found
                .has_releases()
                .then(|| found.releases(text(1)))
                .transpose()?;
            json!([line, releases.as_deref()])
        }
        "requirements" => json!(reader().requirements_of(text(1), text(2))?),
        "supports" => reader().supports(text(1), text(2), text(3), text(4), option(5))?,
        "resolve" => reader().resolve(&args[1])?,
        "first" => reader().first_supporting(text(1), text(2), text(3), option(4))?,
        "joint" => reader().supports_query(&args[1])?,
        "replay" => replay_evidence(list(&args[0]), &args[1])?,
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
        .chars()
        .zip(right.chars())
        .take_while(|(a, b)| a == b)
        .count();
    let cut = |text: &str| {
        text.chars()
            .skip(at.saturating_sub(120))
            .take(260)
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
    let path = std::env::var("EBB_E4_CASES").unwrap_or_else(|_| {
        concat!(env!("CARGO_MANIFEST_DIR"), "/tests/fixtures/e4.jsonl").to_owned()
    });
    configure_active_data(DataSourceOptions {
        pinned_version: Some("bundled".to_owned()),
        ..DataSourceOptions::default()
    });
    let recording = std::fs::read_to_string(path).unwrap();
    let mut differences = Vec::new();
    let mut total = 0;
    let mut pool: Vec<Value> = Vec::new();
    let mut readers = Readers::new();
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
        if function == "tables" {
            for (name, tables) in case["args"][0].as_object().unwrap() {
                let tables = if tables.is_null() {
                    velella_ebb::compat::bundled_compatibility_tables().unwrap()
                } else {
                    list(tables)
                };
                readers.insert(name.clone(), create_compatibility_reader(tables).unwrap());
            }
            continue;
        }
        total += 1;
        let found = answer(function, list(&case["args"]), &readers).map(|v| v.to_string());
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
                format!("{function} {}\n{}", case["args"], around(expected, &found)),
            ));
        }
    }
    assert!(total > 1000, "{total}");
    let mut shown = HashMap::new();
    let report: Vec<String> = differences
        .iter()
        .filter(|(function, _)| {
            let count = shown.entry(function.as_str()).or_insert(0);
            *count += 1;
            *count <= 2
        })
        .map(|(_, d)| {
            let (head, tail) = d.split_once('\n').unwrap_or((d, ""));
            format!("{}{tail}", head.chars().take(700).collect::<String>())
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
