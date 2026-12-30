//! Ported from `src/upcoming.ts`. `UpcomingError` is an [`EbbError`] with no documentation link.

use std::collections::HashSet;
use std::sync::{Arc, LazyLock};

use chrono::{Datelike, NaiveDate, Utc};
use regex::Regex;
use serde_json::{Map, Value, json};

use crate::check_core::{ecosystem_rules, end_of_life_month_from_rule, put};
use crate::data::load::{BUNDLED_ECOSYSTEMS, load_ecosystem};
use crate::errors::{EbbError, EbbErrorCode};
use crate::purl::{identity_of, js_cmp, js_trim, locale_compare, parse_purl, purl_identity};
use crate::purl_alias::same_rule_identity;
use crate::registry::{day_number, js_number, parse_day};
use crate::result::{invalid_date, require_day};
use crate::rule_match::Rule;
use crate::vers::vers_contains_str;

fn upcoming_error(message: String) -> EbbError {
    EbbError::plain(EbbErrorCode::Internal, message)
}

/// `new Date(…).toISOString().slice(0, 10)`.
fn iso_day(date: Option<NaiveDate>) -> Result<String, EbbError> {
    let date = date.ok_or_else(|| upcoming_error("Invalid time value".to_owned()))?;
    Ok(if date.year() > 9999 {
        format!("+{:06}-{:02}", date.year(), date.month())
    } else {
        format!("{:04}-{:02}-{:02}", date.year(), date.month(), date.day())
    })
}

pub fn today() -> String {
    Utc::now().format("%Y-%m-%d").to_string()
}

/// Add whole days to a UTC day.
pub fn add_days(date: &str, days: f64) -> Result<String, EbbError> {
    iso_day(
        parse_day(date)
            .and_then(|date| date.checked_add_signed(chrono::TimeDelta::try_days(days as i64)?)),
    )
}

/// Add whole months to a UTC day, clamping month-end days.
pub fn add_months(date: &str, months: f64) -> Result<String, EbbError> {
    let target = parse_day(date).and_then(|date| {
        // `Date.UTC` reads the years 0 to 99 as 1900 to 1999.
        let year = i64::from(date.year());
        let year = if (0..=99).contains(&year) {
            year + 1900
        } else {
            year
        };
        let total = (year * 12 + i64::from(date.month0())).checked_add(months as i64)?;
        let (year, month) = (
            i32::try_from(total.div_euclid(12)).ok()?,
            total.rem_euclid(12) as u32 + 1,
        );
        (1..=date.day())
            .rev()
            .find_map(|day| NaiveDate::from_ymd_opt(year, month, day))
    });
    iso_day(target)
}

/// A parsed `--within` window.
#[derive(Debug)]
pub struct ParsedWithin {
    pub until: String,
    pub days: f64,
    pub span: String,
}

/// `30d`, `2w`, `3m`, `1y`, or a number of days.
pub fn parse_within_window(within: Option<&Value>, as_of: &str) -> Result<ParsedWithin, EbbError> {
    let days_window = |days: f64, span: String| {
        Ok(ParsedWithin {
            until: add_days(as_of, days)?,
            days,
            span,
        })
    };
    let text = match within {
        None | Some(Value::Null) => return days_window(90.0, "90d".to_owned()),
        Some(Value::Number(number)) => {
            let days = number.as_f64().unwrap_or(f64::NAN);
            if !days.is_finite() || days < 0.0 || days.fract() != 0.0 {
                return Err(upcoming_error(format!(
                    "Invalid within window \"{}\". Expected a non-negative integer of days.",
                    js_number(days)
                )));
            }
            return days_window(days, format!("{}d", js_number(days)));
        }
        Some(Value::String(text)) if text.is_empty() => {
            return days_window(90.0, "90d".to_owned());
        }
        Some(Value::String(text)) => text,
        Some(other) => {
            return Err(upcoming_error(format!(
                "Invalid within window \"{other}\"."
            )));
        }
    };
    static SHAPE: LazyLock<Regex> =
        LazyLock::new(|| Regex::new(r"^([0-9]+)\s*([dwmyDWMY])?$").expect("a constant pattern"));
    let Some(found) = SHAPE.captures(js_trim(text)) else {
        return Err(upcoming_error(format!(
            "Invalid within window \"{text}\". Expected format like \"30d\", \"2w\", \"3m\", \"1y\", or number of days."
        )));
    };
    let amount: f64 = found[1].parse().unwrap_or(f64::INFINITY);
    let unit = found
        .get(2)
        .map_or_else(|| "d".to_owned(), |u| u.as_str().to_lowercase());
    let span = format!("{}{unit}", js_number(amount));
    match unit.as_str() {
        "d" => days_window(amount, span),
        "w" => days_window(amount * 7.0, span),
        _ => {
            let months = if unit == "y" { amount * 12.0 } else { amount };
            let until = add_months(as_of, months)?;
            let days = day_number(&until)
                .zip(day_number(as_of))
                .map_or(f64::NAN, |(to, from)| (to - from) as f64);
            Ok(ParsedWithin { until, days, span })
        }
    }
}

/// Filters and date options of the query.
#[derive(Default)]
pub struct UpcomingOptions<'a> {
    pub within: Option<&'a Value>,
    pub ecosystem: Option<&'a [String]>,
    pub purls: Option<&'a [String]>,
    pub as_of: Option<&'a str>,
    pub rules: Option<&'a [Arc<Rule>]>,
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

/// Deadlines from the reference day to the end of the window.
pub fn upcoming(options: &UpcomingOptions) -> Result<Value, EbbError> {
    let as_of = options.as_of.map_or_else(today, str::to_owned);
    if parse_day(&as_of).is_none() {
        return Err(invalid_date(&as_of));
    }
    let window = parse_within_window(options.within, &as_of)?;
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
        None => {
            let named: Vec<&str> = match ecosystems.as_deref().filter(|names| !names.is_empty()) {
                Some(names) => {
                    let mut seen = HashSet::new();
                    names
                        .iter()
                        .map(String::as_str)
                        .filter(|name| BUNDLED_ECOSYSTEMS.contains(name) && seen.insert(*name))
                        .collect()
                }
                None => BUNDLED_ECOSYSTEMS.to_vec(),
            };
            let mut rules = Vec::new();
            for name in named {
                rules.extend(ecosystem_rules(&*load_ecosystem(name)?));
            }
            rules
        }
    };

    let start = require_day(&as_of)?;
    let mut seen = HashSet::new();
    let mut items: Vec<Value> = Vec::new();
    for rule in &candidates {
        let Some(deadline) = rule.deadline.as_deref() else {
            continue;
        };
        let Some(end) = day_number(deadline) else {
            continue;
        };
        if js_cmp(deadline, &as_of).is_lt() || js_cmp(deadline, &window.until).is_gt() {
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
        let mut item = Map::new();
        for (key, value) in [
            ("ruleId", json!(rule.id)),
            ("purl", json!(rule.purl)),
            ("ecosystem", json!(rule.ecosystem)),
            ("event", json!(rule.event)),
            ("title", json!(rule.title)),
            ("severity", json!(rule.severity)),
            ("deadline", json!(deadline)),
            ("daysLeft", json!((end - start).max(0))),
            ("estimated", json!(estimated(rule))),
            ("replacement", json!(rule.replacement)),
            ("sources", rule.raw["sources"].clone()),
            ("reviewedAt", json!(rule.provenance.reviewed_at)),
        ] {
            item.insert(key.to_owned(), value);
        }
        let month = end_of_life_month_from_rule(rule).filter(|month| !month.is_empty());
        put(&mut item, "datePrecision", month.map(|_| "month"));
        items.push(item.into());
    }
    let text = |item: &Value, key: &str| item[key].as_str().unwrap_or_default().to_owned();
    items.sort_by(|a, b| {
        locale_compare(&text(a, "deadline"), &text(b, "deadline"))
            .then_with(|| {
                severity_rank(&text(a, "severity")).cmp(&severity_rank(&text(b, "severity")))
            })
            .then_with(|| locale_compare(&text(a, "ruleId"), &text(b, "ruleId")))
    });
    Ok(json!({
        "asOf": as_of,
        "within": window.span,
        "until": window.until,
        "count": items.len(),
        "items": items,
    }))
}
