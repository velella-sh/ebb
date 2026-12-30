//! Ported from `src/recent.ts`.

use std::collections::HashSet;
use std::sync::{Arc, LazyLock};

use regex::Regex;
use serde_json::{Map, Value, json};

use crate::check_core::{ecosystem_rules, end_of_life_month_from_rule};
use crate::data::load::{BUNDLED_ECOSYSTEMS, load_ecosystem};
use crate::errors::{EbbError, EbbErrorCode};
use crate::purl::{identity_of, js_trim, locale_compare, parse_purl, purl_identity};
use crate::purl_alias::same_rule_identity;
use crate::registry::{day_number, parse_day};
use crate::rule_match::Rule;
use crate::upcoming::{add_days, add_months, parse_within_window, today};
use crate::vers::vers_contains_str;

#[derive(Default)]
pub struct RecentOptions<'a> {
    pub within: Option<&'a Value>,
    pub ecosystem: Option<&'a [String]>,
    pub purls: Option<&'a [String]>,
    pub as_of: Option<&'a str>,
    pub rules: Option<&'a [Arc<Rule>]>,
}

/// The normalized span and the first day of the window that ends on `as_of`.
pub fn compute_since_date(
    within: Option<&Value>,
    as_of: &str,
) -> Result<(String, String), EbbError> {
    static SHAPE: LazyLock<Regex> =
        LazyLock::new(|| Regex::new(r"^([0-9]+)\s*([dwmyDWMY])?$").expect("a constant pattern"));
    let parsed = parse_within_window(within, as_of)?;
    if let Some(Value::String(text)) = within
        && let Some(found) = SHAPE.captures(js_trim(text))
    {
        let amount: f64 = found[1].parse().unwrap_or(f64::INFINITY);
        let months = match found.get(2).map(|unit| unit.as_str()) {
            Some("m" | "M") => Some(amount),
            Some("y" | "Y") => Some(amount * 12.0),
            _ => None,
        };
        if let Some(months) = months {
            return Ok((parsed.span, add_months(as_of, -months)?));
        }
    }
    Ok((parsed.span, add_days(as_of, -parsed.days)?))
}

fn severity_rank(severity: &str) -> usize {
    ["critical", "high", "medium", "low", "info"]
        .iter()
        .position(|found| *found == severity)
        .unwrap_or(99)
}

fn truthy(value: &Value) -> bool {
    match value {
        Value::Null => false,
        Value::Bool(value) => *value,
        Value::Number(number) => number.as_f64() != Some(0.0),
        Value::String(text) => !text.is_empty(),
        _ => true,
    }
}

fn estimated(rule: &Rule) -> bool {
    let scheduled = rule.raw["event"] == "scheduled-end-of-life";
    [
        &rule.raw["estimated"],
        &rule.raw["x-ruby"]["estimated"],
        &rule.raw["x-estimated"],
    ]
    .into_iter()
    .find(|value| !value.is_null())
    .map_or_else(|| scheduled && truthy(&rule.raw["tentative"]), truthy)
}

/// The rules of the named bundled ecosystems, or of all of them.
pub(crate) fn bundled_rules_of(names: Option<&[String]>) -> Result<Vec<Arc<Rule>>, EbbError> {
    let mut seen = HashSet::new();
    let names: Vec<&str> = match names.filter(|names| !names.is_empty()) {
        Some(names) => names
            .iter()
            .map(String::as_str)
            .filter(|name| BUNDLED_ECOSYSTEMS.contains(name) && seen.insert(*name))
            .collect(),
        None => BUNDLED_ECOSYSTEMS.to_vec(),
    };
    let mut rules = Vec::new();
    for name in names {
        rules.extend(ecosystem_rules(&*load_ecosystem(name)?));
    }
    Ok(rules)
}

/// Lifecycle events that ended within the window.
pub fn recent(options: &RecentOptions) -> Result<Value, EbbError> {
    let as_of = options.as_of.map_or_else(today, str::to_owned);
    let invalid = || {
        EbbError::new(
            EbbErrorCode::InvalidDate,
            format!("\"{as_of}\" is not a date (YYYY-MM-DD)."),
        )
    };
    let reference = day_number(&as_of).ok_or_else(invalid)?;
    let (span, since) = compute_since_date(options.within, &as_of)?;

    let ecosystems: Option<Vec<String>> = options.ecosystem.map(|names| {
        names
            .iter()
            .map(|name| js_trim(name).to_lowercase())
            .filter(|name| !name.is_empty())
            .collect()
    });
    // A target is `(identity, version)`; an unreadable PURL is its own identity.
    let targets: Option<Vec<(String, Option<String>)>> = options
        .purls
        .filter(|purls| !purls.is_empty())
        .map(|purls| {
            purls
                .iter()
                .map(|purl| {
                    parse_purl(purl)
                        .and_then(|parsed| Ok((identity_of(&parsed)?, parsed.version.clone())))
                        .unwrap_or_else(|_| (js_trim(purl).to_owned(), None))
                })
                .collect()
        });
    let candidates = match options.rules {
        Some(rules) => rules.to_vec(),
        None => bundled_rules_of(ecosystems.as_deref())?,
    };

    let mut seen = HashSet::new();
    let mut items: Vec<Value> = Vec::new();
    for rule in &candidates {
        let Some(deadline) = rule.deadline.as_deref().filter(|d| parse_day(d).is_some()) else {
            continue;
        };
        if deadline < since.as_str() || deadline > as_of.as_str() {
            continue;
        }
        if ecosystems
            .as_ref()
            .is_some_and(|names| !names.contains(&rule.ecosystem.to_lowercase()))
        {
            continue;
        }
        if let Some(targets) = &targets {
            let identity = purl_identity(&rule.purl).unwrap_or_else(|_| rule.purl.clone());
            let wanted = targets.iter().any(|(target, version)| {
                same_rule_identity(target, &identity)
                    && version
                        .as_deref()
                        .filter(|version| !version.is_empty())
                        .is_none_or(|v| vers_contains_str(&rule.vers, v).unwrap_or(false))
            });
            if !wanted {
                continue;
            }
        }
        if !seen.insert(rule.id.as_str()) {
            continue;
        }
        let ago = day_number(deadline).map_or(0, |day| (reference - day).max(0));
        let mut item = Map::new();
        for (key, value) in [
            ("ruleId", json!(rule.id)),
            ("purl", json!(rule.purl)),
            ("ecosystem", json!(rule.ecosystem)),
            ("event", json!(rule.event)),
            ("title", json!(rule.title)),
            ("severity", json!(rule.severity)),
            ("deadline", json!(deadline)),
            ("daysAgo", json!(ago)),
            ("estimated", json!(estimated(rule))),
            ("replacement", json!(rule.replacement)),
            ("sources", rule.raw["sources"].clone()),
            ("reviewedAt", json!(rule.provenance.reviewed_at)),
        ] {
            item.insert(key.to_owned(), value);
        }
        if end_of_life_month_from_rule(rule).is_some_and(|month| !month.is_empty()) {
            item.insert("datePrecision".to_owned(), "month".into());
        }
        items.push(item.into());
    }
    let text = |item: &Value, key: &str| item[key].as_str().unwrap_or_default().to_owned();
    items.sort_by(|a, b| {
        locale_compare(&text(b, "deadline"), &text(a, "deadline"))
            .then_with(|| {
                severity_rank(&text(a, "severity")).cmp(&severity_rank(&text(b, "severity")))
            })
            .then_with(|| locale_compare(&text(a, "ruleId"), &text(b, "ruleId")))
    });
    Ok(json!({
        "asOf": as_of,
        "within": span,
        "since": since,
        "count": items.len(),
        "items": items,
    }))
}
