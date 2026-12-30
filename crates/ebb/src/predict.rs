//! Ported from `src/predict.ts`. A prediction stays a `Value`, as the table writes it.

use std::sync::{Arc, LazyLock};

use serde_json::Value;

use crate::data::bundled_data::bundled_text;
use crate::errors::{EbbError, EbbErrorCode};
use crate::purl::{normalize_purl, purl_identity};
use crate::purl_alias::registered_rule_alias;
use crate::rule_match::Rule;
use crate::rule_versions::rule_covers_line_range;
use crate::rules_for_core::rules_for;
use crate::types::domain::UsageMatcher;
use crate::types::registry::LifecycleEvent;
use crate::vers::vers_contains_str;

pub fn is_dated_end(rule: &Rule) -> bool {
    rule.deadline.as_deref().is_some_and(|day| !day.is_empty())
        && matches!(
            rule.event,
            LifecycleEvent::EndOfLife
                | LifecycleEvent::ScheduledEndOfLife
                | LifecycleEvent::EndOfSupport
        )
        && !rule
            .usage
            .iter()
            .flatten()
            .any(|matcher| matches!(matcher, UsageMatcher::Symbol { .. }))
}

fn table() -> Result<&'static Value, EbbError> {
    static TABLE: LazyLock<Option<Value>> = LazyLock::new(|| {
        serde_json::from_str(&bundled_text("registry/tables/predictions.json")?).ok()
    });
    TABLE.as_ref().ok_or_else(|| {
        EbbError::new(
            EbbErrorCode::PackageFileNotFound,
            "Ebb package file not found: registry/tables/predictions.json",
        )
    })
}

fn line_vers(prediction: &Value) -> &str {
    prediction["lineVers"].as_str().unwrap_or_default()
}

/// The predictions of a supplied table for one component, without the lines a rule already dates.
pub fn predictions_in(table: &Value, purl: &str) -> Result<Vec<Value>, EbbError> {
    let identity = purl_identity(&normalize_purl(purl)?)?;
    let alias = registered_rule_alias(&identity);
    let candidates: Vec<&Value> = table["predictions"]
        .as_array()
        .into_iter()
        .flatten()
        .filter(|p| p["purl"] == identity.as_str() || alias.is_some_and(|alias| p["purl"] == alias))
        .collect();
    if candidates.is_empty() {
        return Ok(Vec::new());
    }
    let dated = rules_for(&identity, None)?;
    let mut kept = Vec::new();
    'candidates: for candidate in candidates {
        for rule in dated.iter().filter(|rule| is_dated_end(rule)) {
            if rule_covers_line_range(&rule.vers, line_vers(candidate))? {
                continue 'candidates;
            }
        }
        kept.push(candidate.clone());
    }
    Ok(kept)
}

/// Planning data for one component, apart from the lifecycle results.
pub fn predictions(purl: &str) -> Result<Vec<Value>, EbbError> {
    predictions_in(table()?, purl)
}

/// A version's estimate in supplied data, unless a reviewed end rule already dates it.
pub fn prediction_for_version(
    candidates: &[Value],
    dated: &[Arc<Rule>],
    version: &str,
) -> Result<Option<Value>, EbbError> {
    let mut found = None;
    for candidate in candidates {
        if vers_contains_str(line_vers(candidate), version)? {
            found = Some(candidate);
            break;
        }
    }
    let Some(found) = found else { return Ok(None) };
    for rule in dated.iter().filter(|rule| is_dated_end(rule)) {
        if vers_contains_str(&rule.vers, version)? {
            return Ok(None);
        }
    }
    Ok(Some(found.clone()))
}

/// The estimate for a version of a supplied table.
pub fn predict_eol_in(table: &Value, purl: &str, version: &str) -> Result<Option<Value>, EbbError> {
    let candidates = predictions_in(table, purl)?;
    if candidates.is_empty() {
        return Ok(None);
    }
    prediction_for_version(&candidates, &rules_for(purl, None)?, version)
}

pub fn predict_eol(purl: &str, version: &str) -> Result<Option<Value>, EbbError> {
    predict_eol_in(table()?, purl, version)
}
