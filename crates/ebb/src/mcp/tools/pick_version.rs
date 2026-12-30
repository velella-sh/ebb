//! Ported from `src/mcp/tools/pick_version.ts`.

use indexmap::IndexSet;
use serde_json::{Map, Value, json};

use super::{error, reply_json, trimmed};
use crate::errors::{EbbError, EbbErrorCode};
use crate::mcp::format::rule_evidence;
use crate::pick_version::{SupportedVersionsOptions, supported_versions};
use crate::rules_for_core::rules_for;

fn list<'a>(result: &'a Value, key: &str) -> impl Iterator<Item = &'a Value> {
    result[key].as_array().into_iter().flatten()
}

fn summary(result: &Value) -> String {
    let text = |value: &Value| value.as_str().unwrap_or_default().to_owned();
    let lines: Vec<String> = list(result, "lines")
        .map(|line| text(&line["id"]))
        .collect();
    let lines = if lines.is_empty() {
        "none".to_owned()
    } else {
        lines.join(", ")
    };
    let mut out = vec![
        format!(
            "{} as of {}",
            result["purl"].as_str().unwrap_or("unknown"),
            text(&result["asOf"])
        ),
        format!(
            "complete: {}",
            if result["complete"] == true {
                "yes"
            } else {
                "no"
            }
        ),
        format!("lines: {lines}"),
        format!(
            "recommended: {}",
            result["recommendation"]["lineId"]
                .as_str()
                .unwrap_or("none")
        ),
        text(&result["reason"]),
    ];
    out.extend(list(result, "notes").map(text));
    out.join("\n")
}

pub(super) fn call(args: &Map<String, Value>) -> Result<Value, EbbError> {
    let purl = trimmed(args, "purl");
    if purl.is_empty() {
        return Err(error(
            EbbErrorCode::InvalidPurl,
            "'purl' parameter is required and must not be empty.",
        ));
    }
    let as_of = match args.get("as_of") {
        None => None,
        Some(Value::String(day)) => Some(day.as_str()),
        Some(_) => {
            return Err(error(
                EbbErrorCode::InvalidDate,
                "'as_of' must be a date string (YYYY-MM-DD).",
            ));
        }
    };
    let lts_only = match args.get("lts_only") {
        None => false,
        Some(Value::Bool(value)) => *value,
        Some(_) => {
            return Err(error(
                EbbErrorCode::InvalidPurl,
                "'lts_only' must be a boolean.",
            ));
        }
    };
    let result = supported_versions(
        purl,
        &SupportedVersionsOptions {
            as_of,
            rules: None,
            lts_only,
        },
    )?;
    let rules = match result["purl"].as_str().filter(|purl| !purl.is_empty()) {
        Some(purl) => rules_for(purl, None)?,
        None => Vec::new(),
    };
    let lines: Vec<Value> = list(&result, "lines")
        .map(|line| {
            let mut out = line.clone();
            if let Some(rule) = rules.iter().find(|rule| line["ruleId"] == rule.id.as_str()) {
                for (key, value) in rule_evidence(Some(rule)) {
                    out[key.as_str()] = value;
                }
                out["sources"] = rule.raw["sources"].clone();
                out["reviewedAt"] = rule.provenance.reviewed_at.clone().into();
                out["replacement"] = rule.raw["replacement"].clone();
            }
            out
        })
        .collect();

    let mut payload = json!({ "summary": summary(&result) });
    for (key, value) in result.as_object().into_iter().flatten() {
        payload[key.as_str()] = value.clone();
    }
    payload["lines"] = lines.clone().into();

    let urls: IndexSet<&str> = lines
        .iter()
        .flat_map(|line| list(line, "sources"))
        .filter_map(|source| source["url"].as_str())
        .collect();
    let mut structured = Map::new();
    for key in [
        "purl",
        "asOf",
        "lines",
        "sourceUrls",
        "recommendation",
        "reason",
        "complete",
        "notes",
    ] {
        let value = match key {
            "lines" => Some(Value::from(lines.clone())),
            "sourceUrls" => Some(json!(urls)),
            _ => result.get(key).cloned(),
        };
        if let Some(value) = value {
            structured.insert(key.to_owned(), value);
        }
    }
    Ok(reply_json(&payload, structured.into()))
}
