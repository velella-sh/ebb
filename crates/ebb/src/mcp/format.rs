//! Ported from `src/mcp/format.ts`.

use std::sync::Arc;

use indexmap::IndexSet;
use serde_json::{Map, Value, json};

use crate::check_core::end_of_life_month_from_rule;
use crate::confidence::confidence_of;
use crate::data::load::load_ecosystem;
use crate::data_status::{DataStatusOptions, data_status};
use crate::errors::{EbbError, error_details, error_text};
use crate::rule_match::Rule;
use crate::site_routes::canonical_rule_url;
use crate::sources_of::{SourcesOfOptions, sources_of};

const TENTATIVE_MATCH: &str =
    "This finding has tentative confidence. Verify it against primary sources before acting on it.";
const TENTATIVE_RESULT: &str = "One or more findings have tentative confidence: please verify them against primary documentation before taking action.";

/// `{ ...result, sourceUrls, matches: matches with deadline }`.
pub fn with_lifecycle_fields(result: &Value) -> Value {
    let mut out = result.clone();
    out["sourceUrls"] = result["provenance"]["sources"].clone();
    for found in out["matches"].as_array_mut().into_iter().flatten() {
        found["deadline"] = found["date"].clone();
    }
    out
}

pub fn evidence_rule(ecosystem: &str, id: &str) -> Result<Option<Arc<Rule>>, EbbError> {
    let loaded = load_ecosystem(ecosystem)?;
    Ok(loaded
        .rules
        .iter()
        .rposition(|rule| rule.id == id)
        .map(|index| {
            Rule::new(
                loaded.rules[index].clone(),
                loaded.document["rules"][index].clone(),
            )
        }))
}

pub fn rule_evidence(rule: Option<&Rule>) -> Map<String, Value> {
    let mut out = Map::new();
    let Some(rule) = rule else { return out };
    for key in ["migration", "noSuccessor", "replacements"] {
        let value = &rule.raw[key];
        if !value.is_null() && value.as_array().is_none_or(|list| !list.is_empty()) {
            out.insert(key.to_owned(), value.clone());
        }
    }
    if end_of_life_month_from_rule(rule).is_some_and(|month| !month.is_empty()) {
        out.insert("datePrecision".to_owned(), "month".into());
    }
    out
}

fn format_match(found: &Value) -> Value {
    let rule_id = found["ruleId"].as_str().unwrap_or_default();
    let mut meta = None;
    let mut reviewer = Value::Null;
    let mut sources = found["sources"].clone();
    // A lookup that fails keeps the match's own sources.
    if let Ok(known) = sources_of(rule_id, &SourcesOfOptions::default()) {
        reviewer = known["provenance"]["reviewer"].clone();
        if known["sources"].as_array().is_some_and(|l| !l.is_empty()) {
            sources = known["sources"].clone();
        }
        let ecosystem = known["ecosystem"].as_str().unwrap_or_default();
        meta = evidence_rule(ecosystem, rule_id).ok().flatten();
    }
    let raw = meta.as_deref().map(|rule| &rule.raw);
    let present = |value: &Value| (!value.is_null()).then(|| value.clone());
    let confidence = present(&found["confidence"])
        .or_else(|| raw.and_then(|raw| present(&raw["confidence"])))
        .unwrap_or_else(|| confidence_of(found).as_str().into());
    let reviewed_at = present(&found["reviewedAt"])
        .or_else(|| raw.and_then(|raw| present(&raw["provenance"]["reviewedAt"])))
        .unwrap_or_else(|| "".into());
    let note = raw
        .map(|raw| raw["confidenceNote"].clone())
        .filter(|note| note.as_str().is_some_and(|note| !note.is_empty()));
    let tentative = confidence == "tentative";

    let mut out = rule_evidence(meta.as_deref());
    if let Some(url) = canonical_rule_url(rule_id) {
        out.insert("canonicalUrl".to_owned(), url.into());
    }
    for (key, value) in found.as_object().into_iter().flatten() {
        out.insert(key.clone(), value.clone());
    }
    out.insert("sources".to_owned(), sources);
    out.insert("reviewer".to_owned(), reviewer);
    out.insert("reviewedAt".to_owned(), reviewed_at);
    out.insert("confidence".to_owned(), confidence);
    if let Some(note) = note {
        out.insert("confidenceNote".to_owned(), note);
    }
    if tentative {
        out.insert("verificationAdvice".to_owned(), TENTATIVE_MATCH.into());
    }
    out.into()
}

fn current_data_version() -> Option<String> {
    data_status(&DataStatusOptions::default())
        .ok()
        .map(|status| status.version)
        .filter(|version| !version.is_empty())
}

fn strings(value: &Value) -> impl Iterator<Item = &str> {
    value
        .as_array()
        .into_iter()
        .flatten()
        .filter_map(Value::as_str)
}

fn owned(set: IndexSet<&str>) -> Vec<String> {
    set.into_iter().map(str::to_owned).collect()
}

pub fn format_check_result(result: &Value) -> Value {
    let matches: Vec<Value> = result["matches"]
        .as_array()
        .into_iter()
        .flatten()
        .map(format_match)
        .collect();
    let mut urls = IndexSet::new();
    let mut reviewers = IndexSet::new();
    let mut tentative = false;
    for found in &matches {
        if let Some(reviewer) = found["reviewer"].as_str().filter(|name| !name.is_empty()) {
            reviewers.insert(reviewer);
        }
        for source in found["sources"].as_array().into_iter().flatten() {
            if let Some(url) = source["url"].as_str().filter(|url| !url.is_empty()) {
                urls.insert(url);
            }
        }
        tentative |= found["confidence"] == "tentative";
    }
    let provenance = json!({ "sources": owned(urls), "reviewers": owned(reviewers) });
    let mut out = result.clone();
    out["matches"] = matches.into();
    if let Some(version) = current_data_version() {
        out["dataVersion"] = version.into();
    }
    out["provenance"] = provenance;
    if tentative {
        out["verificationAdvice"] = TENTATIVE_RESULT.into();
    }
    out
}

pub fn format_check_all_result(result: &Value) -> Value {
    let results: Vec<Value> = result["results"]
        .as_array()
        .into_iter()
        .flatten()
        .map(|entry| {
            if entry["status"] == "error" {
                entry.clone()
            } else {
                format_check_result(entry)
            }
        })
        .collect();
    let mut urls = IndexSet::new();
    let mut reviewers = IndexSet::new();
    for entry in &results {
        urls.extend(strings(&entry["provenance"]["sources"]));
        reviewers.extend(strings(&entry["provenance"]["reviewers"]));
    }
    let provenance = json!({ "sources": owned(urls), "reviewers": owned(reviewers) });
    let mut out = Map::new();
    out.insert("results".to_owned(), results.into());
    out.insert("summary".to_owned(), result["summary"].clone());
    if let Some(version) = current_data_version() {
        out.insert("dataVersion".to_owned(), version.into());
    }
    out.insert("provenance".to_owned(), provenance);
    out.into()
}

/// A failed tool call. `suggested_step` is TypeScript's `remedy`.
pub fn tool_error(error: &EbbError) -> Value {
    let details = error_details(error, None);
    json!({
        "content": [{ "type": "text", "text": error_text(&details) }],
        "structuredContent": details,
        "isError": true,
    })
}
