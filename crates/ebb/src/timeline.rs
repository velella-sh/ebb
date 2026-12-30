//! Ported from `src/timeline.ts`.

use std::sync::Arc;

use chrono::Datelike;
use serde_json::{Value, json};

use crate::check_core::{CheckOptions, check, resolve_candidate_rules};
use crate::consequences::{
    evaluate_rule_consequences, legacy_check_milestone, legacy_consequence_milestones,
    sort_consequence_milestones, summarize_consequence_operations,
};
use crate::errors::{EbbError, EbbErrorCode};
use crate::purl::{identity_of, js_trim, normalize_purl, parse_purl, purl_identity};
use crate::registry::parse_day;
use crate::rule_match::{Rule, normalize_version_input, rule_matches_version};
use crate::upcoming::today;

#[derive(Default)]
pub struct TimelineOptions<'a> {
    pub as_of: Option<&'a str>,
    /// Custom rules used instead of the active data.
    pub rules: Option<&'a [Arc<Rule>]>,
}

fn last_day_of_month(month: &str) -> Option<String> {
    let first = parse_day(&format!("{month}-01"))?;
    let next = first.checked_add_months(chrono::Months::new(1))?;
    let last = next.pred_opt()?;
    Some(format!(
        "{:04}-{:02}-{:02}",
        last.year(),
        last.month(),
        last.day()
    ))
}

fn legacy_rule_milestones(rule: &Rule) -> Result<Vec<Value>, EbbError> {
    let month = rule.raw["endOfLifeMonth"]
        .as_str()
        .filter(|month| !month.is_empty());
    let deadline = rule
        .deadline
        .clone()
        .or_else(|| month.and_then(last_day_of_month));
    let mut found = legacy_consequence_milestones(
        &rule.id,
        rule.event,
        deadline.as_deref(),
        month.map(|_| "month"),
        rule.raw["sources"]
            .as_array()
            .map_or(&[][..], Vec::as_slice),
        rule.raw["estimated"] == true,
    )?;
    Ok(found["milestones"]
        .as_array_mut()
        .map(std::mem::take)
        .unwrap_or_default())
}

fn evaluate_rules(
    rules: &[&Arc<Rule>],
    version: &str,
    as_of: &str,
) -> Result<Vec<Value>, EbbError> {
    let normalised = normalize_version_input(version);
    let mut milestones = Vec::new();
    for rule in rules {
        if !rule_matches_version(rule, version, &normalised)? {
            continue;
        }
        match evaluate_rule_consequences(&rule.raw, Some(as_of))? {
            Some(mut found) => {
                if let Some(list) = found["milestones"].as_array_mut() {
                    milestones.append(list);
                }
            }
            None => milestones.extend(legacy_rule_milestones(rule)?),
        }
    }
    sort_consequence_milestones(milestones)
}

fn version_required(name: &str) -> EbbError {
    EbbError::new(
        EbbErrorCode::InvalidVersion,
        format!("Version is required for \"{name}\"."),
    )
}

/// The canonical component and the version of one query.
fn resolve_query(name: &str, version: Option<&str>) -> Result<(String, String), EbbError> {
    let trimmed = js_trim(name);
    let is_purl = trimmed.to_lowercase().starts_with("pkg:");
    let parsed = if is_purl {
        Some(parse_purl(&normalize_purl(trimmed)?)?)
    } else {
        None
    };
    let version = version
        .map(str::to_owned)
        .or_else(|| parsed.as_ref().and_then(|parsed| parsed.version.clone()))
        .filter(|version| !version.is_empty())
        .ok_or_else(|| version_required(trimmed))?;
    let identity = match &parsed {
        Some(parsed) => identity_of(parsed)?,
        None => trimmed.to_owned(),
    };
    Ok((identity, version))
}

fn document(
    purl: &str,
    version: &str,
    as_of: &str,
    milestones: Vec<Value>,
) -> Result<Value, EbbError> {
    let operations = summarize_consequence_operations(&milestones, Some(as_of))?;
    Ok(json!({
        "schemaVersion": "ebb.lifecycle-consequences.v1",
        "query": { "purl": purl, "version": version, "asOf": as_of },
        "milestones": milestones,
        "operations": operations,
    }))
}

/// The milestones and operation states of one component version.
pub fn timeline(
    purl: &str,
    version: Option<&str>,
    options: &TimelineOptions,
) -> Result<Value, EbbError> {
    let as_of = options.as_of.map_or_else(today, str::to_owned);
    if parse_day(&as_of).is_none() {
        return Err(EbbError::new(
            EbbErrorCode::InvalidDate,
            format!("\"{as_of}\" is not a date (YYYY-MM-DD)."),
        ));
    }
    let (identity, version) = resolve_query(purl, version)?;

    if let Some(rules) = options.rules {
        let mut candidates = Vec::new();
        for rule in rules {
            if rule.purl == identity || purl_identity(&rule.purl)? == identity {
                candidates.push(rule);
            }
        }
        let canonical = candidates.first().map_or(&identity, |rule| &rule.purl);
        let milestones = evaluate_rules(&candidates, &version, &as_of)?;
        return document(canonical, &version, &as_of, milestones);
    }

    let result = check(purl, Some(&version), &CheckOptions::on(Some(&as_of)))?;
    let mut canonical = identity;
    if !js_trim(purl).to_lowercase().starts_with("pkg:")
        && let Ok(rules) = resolve_candidate_rules(purl)
        && let Some(rule) = rules.first()
    {
        canonical = rule.purl.clone();
    }
    let mut milestones = Vec::new();
    for found in result["matches"].as_array().into_iter().flatten() {
        if let Some(list) = found["consequences"]["milestones"].as_array() {
            milestones.extend(list.iter().cloned());
        } else {
            milestones.extend(legacy_check_milestone(
                found["ruleId"].as_str().unwrap_or_default(),
                found["event"].as_str().unwrap_or_default(),
                found["date"].as_str(),
                found["datePrecision"].as_str(),
                found["sources"].as_array().map_or(&[][..], Vec::as_slice),
            ));
        }
    }
    let milestones = sort_consequence_milestones(milestones)?;
    document(&canonical, &version, &as_of, milestones)
}
