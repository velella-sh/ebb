//! Replays what TypeScript answered (`rust/record-e5.mjs`). `EBB_E5_CASES` names a larger recording.
//! Answers are compared as text, so key order, number formatting, indentation and newlines count.

use std::path::Path;
use std::sync::Arc;

use chrono::{DateTime, Utc};
use serde_json::{Value, json};
use velella_ebb::bridge::grype::read_grype_report;
use velella_ebb::bridge::merge::{MergeBridgeOptions, format_bridge_markdown, merge_bridge_report};
use velella_ebb::bridge::trivy::read_trivy_report;
use velella_ebb::cli::context::CliIo;
use velella_ebb::data::load::set_data_loader;
use velella_ebb::data::loader::DataLoader;
use velella_ebb::data_bundle::sha256_hex;
use velella_ebb::data_source::{DataSourceOptions, configure_active_data};
use velella_ebb::errors::{EbbError, EbbErrorCode};
use velella_ebb::export::ical::{ToICalOptions, escape_ical_text, fold_ical_line, to_ical};
use velella_ebb::lifecycle_docs::ReadOptions;
use velella_ebb::rule_match::Rule;
use velella_ebb::sbom::check::{CheckSbomOptions, check_sbom};
use velella_ebb::sbom::index::{EnrichSbomOptions, SbomFormat, enrich_sbom};
use velella_ebb::sbom::read::read_sbom;
use velella_ebb::validate::js::{parse, stringify, url};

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

fn format_of(value: &Value) -> Option<SbomFormat> {
    value.as_str().map(|format| match format {
        "cyclonedx" => SbomFormat::Cyclonedx,
        _ => SbomFormat::Spdx,
    })
}

fn json_of(text: &str) -> Result<Value, EbbError> {
    parse(text).map_err(|error| EbbError::plain(EbbErrorCode::Internal, error.message))
}

fn strings(value: &Value) -> Option<Vec<String>> {
    serde_json::from_value(value.clone()).ok()
}

/// Runs a command in a directory holding `files`, and answers `[exit, stdout, stderr]`.
fn command(function: &str, files: &Value, args: &[String], work: &Path) -> String {
    let directory = work.join("case");
    let _ = std::fs::remove_dir_all(&directory);
    std::fs::create_dir_all(&directory).unwrap();
    for (name, text) in files.as_object().unwrap() {
        let path = directory.join(name);
        std::fs::create_dir_all(path.parent().unwrap()).unwrap();
        std::fs::write(path, text.as_str().unwrap()).unwrap();
    }
    std::env::set_current_dir(&directory).unwrap();
    let (mut stdout, mut stderr) = (Vec::new(), Vec::new());
    let exit = {
        let mut io = CliIo {
            stdout: &mut stdout,
            stderr: &mut stderr,
            stdin: None,
        };
        match function {
            "validate" => velella_ebb::validate::cli::run_validate(args, &mut io),
            "conformance" => velella_ebb::conformance::cli::run_conformance(args, &mut io),
            _ => {
                let cwd = std::env::current_dir().unwrap();
                let found = velella_ebb::rule_lint::default_rule_files(&cwd).unwrap();
                let result = velella_ebb::rule_lint::lint_rule_files(&found);
                let text = velella_ebb::rule_lint::render_rule_lint_text(&result);
                let _ = write!(io.stdout, "{}\n{text}", stringify(&result, 0));
                0
            }
        }
    };
    let cwd = std::env::current_dir().unwrap();
    let out = json!([exit, portable(stdout, &cwd), portable(stderr, &cwd)]);
    stringify(&out, 0)
}

/// The output with the working directory as `$CWD/`, also where Windows paths are escaped in JSON.
fn portable(output: Vec<u8>, cwd: &Path) -> String {
    let cwd = cwd.to_str().unwrap();
    String::from_utf8(output)
        .unwrap()
        .replace(&cwd.replace('\\', "\\\\"), "$CWD")
        .replace(cwd, "$CWD")
        .replace("$CWD\\\\", "$CWD/")
        .replace("$CWD\\", "$CWD/")
}

fn answer(function: &str, args: &[Value], work: &Path) -> Result<String, EbbError> {
    let text = |i: usize| args[i].as_str().unwrap_or_default();
    let compact = |value: Value| stringify(&value, 0);
    Ok(match function {
        "json" => stringify(&json_of(text(0))?, 2),
        "url" => compact(json!(url(text(0)).map(|found| found.href()))).replace_quotes(),
        "enrich" => {
            let options = EnrichSbomOptions {
                predictions: args[2] == true,
                ..EnrichSbomOptions::default()
            };
            let now: DateTime<Utc> = "2026-12-30T12:34:56.789Z".parse().unwrap();
            let result = enrich_sbom(&json_of(text(0))?, format_of(&args[1]), now, &options)?;
            format!(
                "{}\n{}",
                stringify(&result.document, 2),
                compact(result.summary.to_value())
            )
        }
        "read" => compact(read_sbom(&args[0], format_of(&args[1]))?.to_value()),
        "checkSbom" => compact(check_sbom(&args[0], &CheckSbomOptions::default())?),
        "cle" | "openeox" => {
            let options = ReadOptions {
                source: args[1]["source"].as_str().unwrap(),
                as_of: args[1]["asOf"].as_str(),
            };
            let read = if function == "cle" {
                velella_ebb::cle::index::read_cle(&args[0], &options)
            } else {
                velella_ebb::openeox::index::read_open_eox(&args[0], &options)
            };
            compact(read.map_err(|error| error.error)?)
        }
        "exportCle" => compact(velella_ebb::export::cle::export_cle(
            args[0].as_array().unwrap(),
        )?),
        "ical" => {
            let filters = &args[0];
            let rules: Vec<Arc<Rule>> = filters["rules"]
                .as_array()
                .unwrap()
                .iter()
                .map(|rule| Rule::from_value(rule).unwrap())
                .collect();
            let ecosystem = strings(&filters["ecosystem"]);
            let purl = strings(&filters["purl"]);
            to_ical(&ToICalOptions {
                rules: Some(&rules),
                as_of: filters["asOf"].as_str(),
                within: filters.get("within"),
                ecosystem: ecosystem.as_deref(),
                purl: purl.as_deref(),
                stamp: filters["stamp"].as_str(),
                name: filters["name"].as_str(),
                base_url: filters["baseUrl"].as_str(),
            })?
        }
        "fold" => format!("{}|{}", escape_ical_text(text(0)), fold_ical_line(text(0))),
        "trivy" | "grype" => {
            let input = if function == "trivy" {
                read_trivy_report(&args[0])?
            } else {
                read_grype_report(&args[0])?
            };
            let options = MergeBridgeOptions {
                as_of: args[1].as_str(),
            };
            let combined = merge_bridge_report(&input, &options);
            let markdown = format_bridge_markdown(&combined);
            format!(
                "{}\n{}\n{markdown}",
                compact(input.to_value()),
                compact(combined)
            )
        }
        "producer" => compact(json!(velella_ebb::conformance::producer::check_producer(
            &json_of(text(0))?,
            text(1),
        )?)),
        "validate" | "conformance" | "lint" => {
            let list = strings(&args[1]).unwrap();
            command(function, &args[0], &list, work)
        }
        other => panic!("unknown function {other}"),
    })
}

/// `record` keeps a string answer as it is, so a URL is not quoted.
trait Unquoted {
    fn replace_quotes(self) -> String;
}

impl Unquoted for String {
    fn replace_quotes(self) -> String {
        serde_json::from_str::<Option<String>>(&self)
            .ok()
            .flatten()
            .unwrap_or(self)
    }
}

/// Where two texts first differ.
fn around(left: &str, right: &str) -> String {
    let at = left
        .chars()
        .zip(right.chars())
        .position(|(a, b)| a != b)
        .unwrap_or_else(|| left.chars().count().min(right.chars().count()));
    let cut = |text: &str| {
        text.chars()
            .skip(at.saturating_sub(80))
            .take(220)
            .collect::<String>()
    };
    format!(
        "\n  TypeScript: {:?}\n  Rust:       {:?}",
        cut(left),
        cut(right)
    )
}

#[test]
fn matches_typescript() {
    let path = std::env::var("EBB_E5_CASES").unwrap_or_else(|_| {
        concat!(env!("CARGO_MANIFEST_DIR"), "/tests/fixtures/e5.jsonl").to_owned()
    });
    configure_active_data(DataSourceOptions {
        pinned_version: Some("bundled".to_owned()),
        ..DataSourceOptions::default()
    });
    let recording = std::fs::read_to_string(path).unwrap();
    let work = std::env::temp_dir().join(format!("ebb-e5-{}", std::process::id()));
    let mut differences = Vec::new();
    let mut total = 0;
    let mut crashes = 0;
    for line in recording.lines() {
        let case: Value = serde_json::from_str(line).unwrap();
        let function = case["fn"].as_str().unwrap();
        if function == "loader" {
            if let Some(documents) = case["args"][0].as_object() {
                set_data_loader(Arc::new(Documents(documents.clone())));
            }
            continue;
        }
        total += 1;
        let found = answer(function, case["args"].as_array().unwrap(), &work);
        // Where TypeScript throws a TypeError, any answer of the port will do, as long as it does not panic.
        if case["crash"].is_string() {
            crashes += 1;
            continue;
        }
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
                format!("{}{}", case["args"], around(expected, &found)),
            ));
        }
    }
    let _ = std::fs::remove_dir_all(&work);
    assert!(total > 500, "{total}");
    println!("{total} cases, {crashes} where TypeScript throws a TypeError");
    let mut shown = std::collections::BTreeMap::new();
    let report: Vec<String> = differences
        .iter()
        .filter(|(function, _)| {
            let count = shown.entry(function.as_str()).or_insert(0);
            *count += 1;
            *count <= 2
        })
        .map(|(function, d)| {
            let (head, tail) = d.split_once('\n').unwrap_or((d, ""));
            format!(
                "[{function}] {}\n{tail}",
                head.chars().take(300).collect::<String>()
            )
        })
        .collect();
    assert!(
        differences.is_empty(),
        "{} of {total} differ {shown:?}:\n{}",
        differences.len(),
        report.join("\n")
    );
}
