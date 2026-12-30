//! Ported from `src/bridge/merge.ts`.

use serde_json::{Map, Value, json};

use super::types::{BridgePackageItem, ScannerBridgeInput};
use crate::check::check;
use crate::check_core::CheckOptions;
use crate::purl::{format_purl, parse_purl};
use crate::registry::js_string;
use crate::rules_for::rules_for;

#[derive(Default)]
pub struct MergeBridgeOptions<'a> {
    /// Reference date for lifecycle evaluation.
    pub as_of: Option<&'a str>,
}

fn entry(item: &BridgePackageItem, status: &Value) -> Map<String, Value> {
    let mut out = Map::new();
    out.insert("packageId".to_owned(), item.id.clone().into());
    out.insert("name".to_owned(), item.name.clone().into());
    out.insert("version".to_owned(), item.version.clone().into());
    if let Some(purl) = &item.purl {
        out.insert("purl".to_owned(), purl.clone().into());
    }
    out.insert("target".to_owned(), item.target.clone().into());
    out.insert("status".to_owned(), status.clone());
    out
}

/// Merges scanner input with Ebb lifecycle rules into a combined report:
/// `{ scanner, scannerVersion, target, counts, lifecycle, warnings, rawReport }`.
pub fn merge_bridge_report(input: &ScannerBridgeInput, options: &MergeBridgeOptions<'_>) -> Value {
    let (mut checked, mut ended, mut deprecated, mut unknown, mut without) = (0, 0, 0, 0, 0);
    let mut lifecycle = Vec::new();

    for item in &input.items {
        let Some(purl) = item.purl.as_deref().filter(|purl| !purl.is_empty()) else {
            without += 1;
            let mut out = entry(item, &"without-purl".into());
            out.shift_remove("purl");
            lifecycle.push(Value::Object(out));
            continue;
        };
        checked += 1;

        let mut base = purl.to_owned();
        let mut version = item.version.clone();
        // Keep the purl as it is if parsing fails.
        if let Ok(mut parsed) = parse_purl(purl) {
            if let Some(found) = parsed.version.take().filter(|v| !v.is_empty())
                && version.is_empty()
            {
                version = found;
            }
            if let Ok(formatted) = format_purl(&parsed) {
                base = formatted;
            }
        }

        let outcome = rules_for(&base, None)
            .ok()
            .filter(|rules| !rules.is_empty())
            .and_then(|_| {
                let options = CheckOptions::on(options.as_of);
                check(&base, Some(&version), &options).ok()
            });
        let Some(outcome) = outcome else {
            unknown += 1;
            lifecycle.push(Value::Object(entry(item, &"unknown".into())));
            continue;
        };

        if outcome["status"] == "end-of-life" {
            ended += 1;
        } else if outcome["status"] == "deprecated" {
            deprecated += 1;
        }

        let first = outcome["matches"].get(0);
        let mut out = entry(item, &outcome["status"]);
        let field = |key: &str| first.and_then(|found| found.get(key));
        if let Some(event) = field("event") {
            out.insert("event".to_owned(), event.clone());
        }
        for (key, from) in [("deadline", "date"), ("replacement", "replacement")] {
            out.insert(key.to_owned(), field(from).cloned().unwrap_or(Value::Null));
        }
        if let Some(rule) = field("ruleId") {
            out.insert("ruleId".to_owned(), rule.clone());
        }
        if first.is_some() {
            out.insert("severity".to_owned(), "high".into());
        }
        lifecycle.push(Value::Object(out));
    }

    // `{ ...report }`: an array spreads into index keys.
    let raw = match &input.raw_report {
        Value::Array(items) => Value::Object(
            items
                .iter()
                .enumerate()
                .map(|(index, item)| (index.to_string(), item.clone()))
                .collect(),
        ),
        other => other.clone(),
    };
    json!({
        "scanner": input.scanner,
        "scannerVersion": input.scanner_version,
        "target": input.target,
        "counts": {
            "checked": checked,
            "endOfLife": ended,
            "deprecated": deprecated,
            "unknown": unknown,
            "withoutPurl": without,
            // Kebab-case aliases.
            "end-of-life": ended,
            "without-purl": without,
        },
        "lifecycle": lifecycle,
        "warnings": input.warnings,
        "rawReport": raw,
    })
}

/// Formats a combined bridge report as a Markdown table with counts and findings.
pub fn format_bridge_markdown(report: &Value) -> String {
    let show = |value: &Value| js_string(Some(value));
    let scanner = show(&report["scanner"]);
    let mut lines = vec![format!("### Ebb Lifecycle Bridge Summary ({scanner})\n")];
    if report["target"].as_str().is_some_and(|t| !t.is_empty()) {
        lines.push(format!("Target: {}", show(&report["target"])));
    }
    let version = show(&report["scannerVersion"]);
    lines.push(format!("Scanner: {scanner} ({version})\n"));

    let counts = &report["counts"];
    lines.push("| Metric | Count |".to_owned());
    lines.push("| :--- | :--- |".to_owned());
    for (label, key) in [
        ("**Total Checked**", "checked"),
        ("❌ **end-of-life**", "endOfLife"),
        ("❌ **deprecated**", "deprecated"),
        ("❓ **unknown**", "unknown"),
        ("⚠️ **without purl**", "withoutPurl"),
    ] {
        lines.push(format!("| {label} | {} |", show(&counts[key])));
    }
    lines.push(String::new());

    for warning in report["warnings"].as_array().into_iter().flatten() {
        lines.push(format!("> ⚠️ **Warning**: {}\n", show(warning)));
    }

    let ended = ["end-of-life", "deprecated", "unsupported", "removed"];
    let findings: Vec<&Value> = report["lifecycle"]
        .as_array()
        .into_iter()
        .flatten()
        .filter(|item| {
            let status = item["status"].as_str().unwrap_or_default();
            ended.contains(&status) || status == "scheduled"
        })
        .collect();

    if findings.is_empty() {
        lines.push("No lifecycle issues (end-of-life or deprecated) detected.\n".to_owned());
    } else {
        lines.push("#### Lifecycle Findings\n".to_owned());
        lines.push("| Target | Package ID | PURL | Status | Deadline | Replacement |".to_owned());
        lines.push("| :--- | :--- | :--- | :--- | :--- | :--- |".to_owned());
        for item in findings {
            let status = show(&item["status"]);
            let mark = if ended.contains(&status.as_str()) {
                "❌"
            } else {
                "⚠️"
            };
            let or_dash = |key: &str| {
                let value = &item[key];
                if value.is_null() {
                    "—".to_owned()
                } else {
                    show(value)
                }
            };
            lines.push(format!(
                "| {} | {} | {} | {mark} {status} | {} | {} |",
                show(&item["target"]),
                show(&item["packageId"]),
                or_dash("purl"),
                or_dash("deadline"),
                or_dash("replacement")
            ));
        }
        lines.push(String::new());
    }
    lines.join("\n")
}
