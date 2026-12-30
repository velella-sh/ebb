//! Ported from `src/sbom/model.ts`.

use indexmap::{IndexMap, IndexSet};
use serde_json::{Map, Value, json};

pub use super::document::{JsonRecord, PROFILE_PREFIX, records, spdx_has_type};

use crate::check::check;
use crate::check_core::{CheckOptions, end_of_life_month_from_rule, resolve_candidate_rules};
use crate::cpe::resolve_cpe;
use crate::create::EbbInstance;
use crate::errors::{EbbError, EbbErrorCode};
use crate::purl::{normalize_purl, parse_purl};
use crate::registry::js_string;
use crate::validate::js;

const RULE_URL_PREFIX: &str = "https://velella.sh/ebb/api/v1/rules/";
const COMMENT_PREFIX: &str = "Ebb lifecycle: ";
const OWNERSHIP_SEPARATOR: &str = "; Ebb fields: ";

pub const UNMAINTAINED_PROFILE: &str = "ebb:lifecycle:unmaintained";

#[derive(Clone, Debug, Default, PartialEq)]
pub struct SbomSummary {
    pub checked: usize,
    pub enriched: usize,
    pub not_identified: Vec<String>,
}

impl SbomSummary {
    pub fn to_value(&self) -> Value {
        json!({ "checked": self.checked, "enriched": self.enriched, "notIdentified": self.not_identified })
    }
}

#[derive(Clone, Debug, PartialEq)]
pub struct Evidence {
    pub rule_id: String,
    pub event: String,
    pub url: String,
    pub evidence_urls: Vec<Value>,
    pub date: Option<Value>,
    /// `{ text?, targets? }`
    pub replacement: Option<Value>,
}

/// A JavaScript truthy value.
pub(crate) fn truthy(value: &Value) -> bool {
    match value {
        Value::Null => false,
        Value::Bool(flag) => *flag,
        Value::Number(number) => number.as_f64() != Some(0.0),
        Value::String(text) => !text.is_empty(),
        _ => true,
    }
}

pub fn is_ebb_reference(url: Option<&Value>, comment: Option<&Value>) -> bool {
    url.and_then(Value::as_str)
        .is_some_and(|url| url.starts_with(RULE_URL_PREFIX))
        && comment
            .and_then(Value::as_str)
            .is_some_and(|comment| comment.starts_with(COMMENT_PREFIX))
}

pub fn previous_value(reference: &Value, key: &str) -> Option<String> {
    let comment = reference["comment"].as_str()?;
    let fields = comment
        .split(OWNERSHIP_SEPARATOR)
        .nth(1)?
        .split(';')
        .next()?;
    let prefix = format!("{key}=");
    fields
        .split(',')
        .find_map(|field| field.strip_prefix(&prefix))
        .map(str::to_owned)
}

pub fn evidence_comment(evidence: &Evidence, added: &[String]) -> String {
    let when = evidence
        .date
        .as_ref()
        .map_or_else(String::new, |date| format!(" ({})", js_string(Some(date))));
    let ownership = if added.is_empty() {
        String::new()
    } else {
        format!("{OWNERSHIP_SEPARATOR}{}", added.join(","))
    };
    format!("{COMMENT_PREFIX}{}{when}{ownership}", evidence.event)
}

#[derive(Clone, Debug, PartialEq)]
pub struct SbomRelease {
    pub canonical: String,
    pub release: String,
}

fn unreadable(error: &EbbError) -> bool {
    matches!(
        error.code,
        EbbErrorCode::InvalidPurl | EbbErrorCode::InvalidVersion
    )
}

fn non_empty(value: Option<&Value>) -> Option<&str> {
    value
        .and_then(Value::as_str)
        .filter(|text| !text.is_empty())
}

/// Canonical Package URL and release for a component whose identity is usable.
pub fn release_of(
    purl: Option<&Value>,
    version: Option<&Value>,
) -> Result<Option<SbomRelease>, EbbError> {
    let Some(purl) = purl
        .and_then(Value::as_str)
        .filter(|purl| purl.starts_with("pkg:"))
    else {
        return Ok(None);
    };
    let found = normalize_purl(purl).and_then(|canonical| {
        let parsed = parse_purl(&canonical)?;
        let declared = non_empty(version);
        let embedded = parsed.version.as_deref().filter(|v| !v.is_empty());
        let release = declared.or(embedded);
        let agrees = declared.is_none() || embedded.is_none() || declared == embedded;
        Ok(release.filter(|_| agrees).map(|release| SbomRelease {
            canonical: canonical.clone(),
            release: release.to_owned(),
        }))
    });
    match found {
        Err(error) if unreadable(&error) => Ok(None),
        found => found,
    }
}

pub fn enrichment_release(
    purl: Option<&Value>,
    version: Option<&Value>,
    cpes: &[Option<&Value>],
) -> Result<Option<SbomRelease>, EbbError> {
    if purl.is_some() {
        return release_of(purl, version);
    }
    let mut canonical: Option<String> = None;
    let mut release = non_empty(version).map(str::to_owned);
    for cpe in cpes {
        let Some(cpe) = cpe.and_then(Value::as_str) else {
            continue;
        };
        let resolved = resolve_cpe(cpe);
        let Some(purl) = resolved.purl.filter(|purl| !purl.is_empty()) else {
            continue;
        };
        if canonical.as_ref().is_some_and(|known| *known != purl) {
            return Ok(None);
        }
        let found = resolved.version.filter(|v| !v.is_empty());
        if release.is_some() && found.is_some() && release != found {
            return Ok(None);
        }
        canonical = Some(purl);
        release = release.or(found);
    }
    Ok(canonical
        .zip(release)
        .map(|(canonical, release)| SbomRelease { canonical, release }))
}

/// The findings and maintenance evidence of one component, and its place in the summary.
pub fn evidence_for(
    component: &Value,
    identity: Option<&SbomRelease>,
    summary: &mut SbomSummary,
    ebb: Option<&EbbInstance>,
) -> Result<(Vec<Evidence>, Vec<Value>), EbbError> {
    if let Some(identity) = identity {
        match found_for(identity, ebb) {
            Ok((evidence, unmaintained)) => {
                summary.checked += 1;
                if !evidence.is_empty() {
                    summary.enriched += 1;
                }
                return Ok((evidence, unmaintained));
            }
            Err(error) if !unreadable(&error) => return Err(error),
            Err(_) => {}
        }
    }
    let name = component["name"].as_str().unwrap_or("(unnamed component)");
    summary.not_identified.push(name.to_owned());
    Ok((Vec::new(), Vec::new()))
}

fn found_for(
    identity: &SbomRelease,
    ebb: Option<&EbbInstance>,
) -> Result<(Vec<Evidence>, Vec<Value>), EbbError> {
    let SbomRelease { canonical, release } = identity;
    let options = CheckOptions::default();
    let result = match ebb {
        Some(ebb) => ebb.check(canonical, Some(release), &options)?,
        None => check(canonical, Some(release), &options)?,
    };
    let rules = match ebb {
        Some(ebb) => ebb.rules_for(canonical, None)?,
        None => resolve_candidate_rules(canonical)?,
    };
    let raw: IndexMap<&str, _> = rules.iter().map(|rule| (rule.id.as_str(), rule)).collect();
    let mut evidence = Vec::new();
    for found in result["matches"].as_array().into_iter().flatten() {
        let Some(rule) = found["ruleId"].as_str().and_then(|id| raw.get(id)) else {
            continue;
        };
        let confidence = rule
            .raw
            .get("confidence")
            .filter(|value| !value.is_null())
            .or_else(|| found.get("confidence"));
        let dated = confidence.is_some_and(|value| value == "confirmed")
            && found["datePrecision"] != "month"
            && (ebb.is_none() || end_of_life_month_from_rule(rule).is_none());
        let urls: IndexSet<&str> = found["sources"]
            .as_array()
            .into_iter()
            .flatten()
            .filter_map(|source| source["url"].as_str())
            .collect();
        let text = found.get("replacement").filter(|value| truthy(value));
        let targets = found.get("replacements").filter(|value| truthy(value));
        let replacement = (text.is_some() || targets.is_some()).then(|| {
            let mut out = Map::new();
            if let Some(text) = text {
                out.insert("text".to_owned(), text.clone());
            }
            if let Some(targets) = targets {
                out.insert("targets".to_owned(), targets.clone());
            }
            Value::Object(out)
        });
        let rule_id = rule.id.clone();
        evidence.push(Evidence {
            url: format!(
                "{RULE_URL_PREFIX}{}.json",
                js::encode_uri_component(&rule_id)
            ),
            event: js_string(rule.raw.get("event")),
            evidence_urls: urls.into_iter().map(Value::from).collect(),
            date: found
                .get("date")
                .filter(|date| dated && truthy(date))
                .cloned(),
            replacement,
            rule_id,
        });
    }
    let unmaintained = result["unmaintainedEvidence"]
        .as_array()
        .cloned()
        .unwrap_or_default();
    Ok((evidence, unmaintained))
}

pub fn is_support_deadline(evidence: &Evidence) -> bool {
    ["end-of-life", "scheduled-end-of-life", "end-of-support"].contains(&evidence.event.as_str())
}
