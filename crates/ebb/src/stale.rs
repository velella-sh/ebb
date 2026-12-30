//! Ported from `src/stale.ts`.

use std::collections::{HashMap, HashSet};
use std::sync::{Arc, LazyLock};

use regex::Regex;
use serde_json::{Map, Value, json};

use crate::data::load::{BUNDLED_ECOSYSTEMS, load_ecosystem};
use crate::errors::{EbbError, EbbErrorCode};
use crate::purl::{js_trim, locale_compare};
use crate::registry::{DEFAULT_MAX_REVIEW_AGE_DAYS, day_number, js_number, js_string, parse_day};
use crate::rule_match::Rule;
use crate::upcoming::{add_days, add_months, today};

pub const STALE_SCHEMA_VERSION: &str = "ebb.stale.v1";
/// How far ahead `staleSoon` looks when the caller does not set `soon_within`.
pub const DEFAULT_STALE_SOON_DAYS: u32 = 30;
/// Marker embedded in the weekly GitHub issue.
pub const STALE_ISSUE_MARKER: &str = "<!-- ebb-stale-rules -->";

#[derive(Debug)]
pub struct ParsedDaySpan {
    pub days: f64,
    pub span: String,
}

#[derive(Default)]
pub struct StaleOptions<'a> {
    /// Overrides every registry's review window: days, or `30d`, `2w`, `3m`, `1y`.
    pub older_than: Option<&'a Value>,
    pub as_of: Option<&'a str>,
    pub rules: Option<&'a [Arc<Rule>]>,
    /// Registry documents that supply rules and review windows.
    pub registries: Option<&'a [Value]>,
    /// A number for every rule, or a map keyed by ecosystem.
    pub max_review_age_days: Option<&'a Value>,
    pub soon_within: Option<&'a Value>,
}

fn invalid(message: String) -> EbbError {
    EbbError::new(EbbErrorCode::InvalidDate, message)
}

fn require_iso_date(value: &str, label: &str) -> Result<i64, EbbError> {
    day_number(value).ok_or_else(|| {
        invalid(format!(
            "\"{value}\" is not a date (YYYY-MM-DD) for {label}."
        ))
    })
}

/// A day span: `90`, `"90d"`, `"2w"`, `"3m"` or `"1y"`.
pub fn parse_day_span(
    value: &Value,
    label: &str,
    as_of: Option<&str>,
) -> Result<ParsedDaySpan, EbbError> {
    let span = |days: f64, unit: &str, amount: f64| {
        Ok(ParsedDaySpan {
            days,
            span: format!("{}{unit}", js_number(amount)),
        })
    };
    let text = match value {
        Value::String(text) => text,
        other => {
            let days = other.as_f64().unwrap_or(f64::NAN);
            if !days.is_finite() || days.fract() != 0.0 || days < 0.0 {
                return Err(invalid(format!(
                    "Invalid {label} \"{}\". Expected a non-negative integer of days.",
                    js_string(Some(other))
                )));
            }
            return span(days, "d", days);
        }
    };
    static SHAPE: LazyLock<Regex> =
        LazyLock::new(|| Regex::new(r"^([0-9]+)\s*([dwmyDWMY])?$").expect("a constant pattern"));
    let trimmed = js_trim(text);
    if trimmed.is_empty() {
        return Err(invalid(format!("Invalid {label} \"{text}\".")));
    }
    let Some(found) = SHAPE.captures(trimmed) else {
        return Err(invalid(format!(
            "Invalid {label} \"{text}\". Expected format like \"30d\", \"2w\", \"3m\", \"1y\", or a number of days."
        )));
    };
    let amount: f64 = found[1].parse().unwrap_or(f64::INFINITY);
    let unit = found
        .get(2)
        .map_or_else(|| "d".to_owned(), |unit| unit.as_str().to_lowercase());
    let origin = as_of
        .filter(|day| parse_day(day).is_some())
        .unwrap_or("1970-01-01");
    match unit.as_str() {
        "d" => span(amount, &unit, amount),
        "w" => span(amount * 7.0, &unit, amount),
        _ => {
            let months = if unit == "y" { amount * 12.0 } else { amount };
            let until = add_months(origin, months)?;
            let days = day_number(&until)
                .zip(day_number(origin))
                .map_or(f64::NAN, |(to, from)| (to - from) as f64);
            span(days, &unit, amount)
        }
    }
}

fn window(days: f64) -> Result<(), EbbError> {
    if days.fract() != 0.0 || !days.is_finite() || days < 1.0 {
        return Err(invalid(format!(
            "Invalid maxReviewAgeDays \"{}\".",
            js_number(days)
        )));
    }
    Ok(())
}

/// The first day on which a rule with this review date is stale.
pub fn stale_on(reviewed_at: &str, max_review_age_days: f64) -> Result<String, EbbError> {
    require_iso_date(reviewed_at, "reviewedAt")?;
    window(max_review_age_days)?;
    add_days(reviewed_at, max_review_age_days + 1.0)
}

fn bundled_window(ecosystem: &str) -> Option<f64> {
    if !BUNDLED_ECOSYSTEMS.contains(&ecosystem) {
        return None;
    }
    load_ecosystem(ecosystem).ok()?.document["freshness"]["maxReviewAgeDays"]
        .as_f64()
        .filter(|days| *days >= 1.0)
}

fn max_review_age(
    ecosystem: &str,
    options: &StaleOptions,
    older_than: Option<f64>,
    freshness: &HashMap<String, f64>,
) -> Result<f64, EbbError> {
    if let Some(days) = older_than {
        return Ok(days);
    }
    match options.max_review_age_days {
        Some(Value::Number(number)) => {
            let days = number.as_f64().unwrap_or(f64::NAN);
            if days.fract() != 0.0 || days < 1.0 {
                return Err(invalid(format!(
                    "Invalid maxReviewAgeDays \"{}\". Expected a positive integer of days.",
                    js_number(days)
                )));
            }
            return Ok(days);
        }
        Some(map) => {
            if let Some(days) = map[ecosystem].as_f64() {
                return Ok(days);
            }
        }
        None => {}
    }
    Ok(freshness
        .get(ecosystem)
        .copied()
        .or_else(|| bundled_window(ecosystem))
        .unwrap_or(DEFAULT_MAX_REVIEW_AGE_DAYS as f64))
}

/// One rule to inspect, as its registry wrote it.
fn collect_rules(options: &StaleOptions) -> Result<(Vec<Value>, HashMap<String, f64>), EbbError> {
    let mut freshness = HashMap::new();
    let mut remember = |registry: &Value| {
        if let Some(days) = registry["freshness"]["maxReviewAgeDays"]
            .as_f64()
            .filter(|days| *days >= 1.0)
        {
            let ecosystem = registry["ecosystem"].as_str().unwrap_or_default();
            freshness.insert(ecosystem.to_owned(), days);
        }
    };
    let rules_of = |registry: &Value| registry["rules"].as_array().cloned().unwrap_or_default();
    options
        .registries
        .into_iter()
        .flatten()
        .for_each(&mut remember);
    let rules = if let Some(rules) = options.rules {
        rules.iter().map(|rule| rule.raw.clone()).collect()
    } else if let Some(registries) = options.registries {
        registries.iter().flat_map(rules_of).collect()
    } else {
        let mut rules = Vec::new();
        for name in BUNDLED_ECOSYSTEMS {
            // A registry that cannot be read is skipped.
            if let Ok(loaded) = load_ecosystem(name) {
                remember(&loaded.document);
                rules.extend(rules_of(&loaded.document));
            }
        }
        rules
    };
    Ok((rules, freshness))
}

/// Rules whose review window has expired, and those that will within `soon_within`.
pub fn stale(options: &StaleOptions) -> Result<Value, EbbError> {
    let as_of = options.as_of.map_or_else(today, str::to_owned);
    let reference = require_iso_date(&as_of, "asOf")?;
    let older_than = options
        .older_than
        .map(|value| parse_day_span(value, "olderThan", Some(&as_of)))
        .transpose()?;
    let default_soon = json!(DEFAULT_STALE_SOON_DAYS);
    let soon = parse_day_span(
        options.soon_within.unwrap_or(&default_soon),
        "soonWithin",
        Some(&as_of),
    )?;

    let (rules, freshness) = collect_rules(options)?;
    let mut stale = Vec::new();
    let mut stale_soon = Vec::new();
    let mut fresh = 0;
    let mut seen = HashSet::new();
    for rule in &rules {
        let text = |key: &str| rule[key].as_str().unwrap_or_default();
        if !seen.insert(text("id")) {
            continue;
        }
        let days = max_review_age(
            text("ecosystem"),
            options,
            older_than.as_ref().map(|span| span.days),
            &freshness,
        )?;
        let provenance = &rule["provenance"];
        let Some((reviewed_at, reviewed)) = provenance["reviewedAt"]
            .as_str()
            .and_then(|day| Some((day, day_number(day)?)))
        else {
            continue;
        };
        let age = reference - reviewed;
        let due = day_number(&stale_on(reviewed_at, days)?).unwrap_or(i64::MAX);
        let until = due.saturating_sub(reference);
        let number = |value: f64| value as i64;
        let mut finding = Map::new();
        finding.insert("ruleId".to_owned(), rule["id"].clone());
        finding.insert("ecosystem".to_owned(), rule["ecosystem"].clone());
        finding.insert("title".to_owned(), rule["title"].clone());
        finding.insert("reviewedAt".to_owned(), reviewed_at.into());
        finding.insert("reviewDue".to_owned(), add_days(reviewed_at, days)?.into());
        if let Some(checks) = provenance.get("checks").filter(|checks| !checks.is_null()) {
            finding.insert("checks".to_owned(), checks.clone());
        }
        finding.insert("reviewer".to_owned(), provenance["reviewer"].clone());
        finding.insert("ageDays".to_owned(), age.into());
        finding.insert("maxReviewAgeDays".to_owned(), number(days).into());
        finding.insert("daysUntilStale".to_owned(), until.into());
        finding.insert("purl".to_owned(), rule["purl"].clone());
        if age as f64 > days {
            stale.push(Value::Object(finding));
        } else if until >= 1 && until as f64 <= soon.days {
            stale_soon.push(Value::Object(finding));
        } else {
            fresh += 1;
        }
    }
    let count = |finding: &Value, key: &str| finding[key].as_i64().unwrap_or_default();
    let id = |finding: &Value| finding["ruleId"].as_str().unwrap_or_default().to_owned();
    stale.sort_by(|a, b| {
        count(b, "ageDays")
            .cmp(&count(a, "ageDays"))
            .then_with(|| locale_compare(&id(a), &id(b)))
    });
    stale_soon.sort_by(|a, b| {
        count(a, "daysUntilStale")
            .cmp(&count(b, "daysUntilStale"))
            .then_with(|| locale_compare(&id(a), &id(b)))
    });
    let counts = json!({
        "stale": stale.len(),
        "staleSoon": stale_soon.len(),
        "fresh": fresh,
        "total": seen.len(),
    });
    Ok(json!({
        "schemaVersion": STALE_SCHEMA_VERSION,
        "asOf": as_of,
        "olderThan": older_than.map(|span| span.span),
        "soonWithin": soon.span,
        "stale": stale,
        "staleSoon": stale_soon,
        "counts": counts,
    }))
}

fn field(entry: &Value, key: &str) -> String {
    js_string(entry.get(key))
}

fn list<'a>(result: &'a Value, key: &str) -> &'a [Value] {
    result[key].as_array().map_or(&[][..], Vec::as_slice)
}

/// Title for the single weekly maintainer issue.
pub fn format_stale_issue_title(result: &Value) -> String {
    format!("Stale lifecycle rules as of {}", field(result, "asOf"))
}

/// Plain-text summary for CLI and logs.
pub fn format_stale_text(result: &Value) -> String {
    let counts = &result["counts"];
    let mut lines = vec![
        format!("Stale rules as of {}", field(result, "asOf")),
        format!(
            "{} stale, {} soon (within {}), {} fresh",
            field(counts, "stale"),
            field(counts, "staleSoon"),
            field(result, "soonWithin"),
            field(counts, "fresh")
        ),
        String::new(),
    ];
    let (stale, soon) = (list(result, "stale"), list(result, "staleSoon"));
    if !stale.is_empty() {
        lines.push("Already stale:".to_owned());
        for entry in stale {
            lines.push(format!(
                "  {}  verified {}  age {}d / {}d",
                field(entry, "ruleId"),
                field(entry, "reviewedAt"),
                field(entry, "ageDays"),
                field(entry, "maxReviewAgeDays")
            ));
        }
        lines.push(String::new());
    }
    if !soon.is_empty() {
        lines.push("Turning stale soon:".to_owned());
        for entry in soon {
            lines.push(format!(
                "  {}  verified {}  stale in {}d",
                field(entry, "ruleId"),
                field(entry, "reviewedAt"),
                field(entry, "daysUntilStale")
            ));
        }
        lines.push(String::new());
    }
    if stale.is_empty() && soon.is_empty() {
        lines.push("No rules need re-verification.".to_owned());
    }
    format!("{}\n", lines.join("\n").trim_end())
}

/// Markdown body for the weekly issue.
pub fn format_stale_issue_body(result: &Value) -> String {
    let counts = &result["counts"];
    let plural = |key: &str| if counts[key] == 1 { "" } else { "s" };
    let mut lines = vec![
        STALE_ISSUE_MARKER.to_owned(),
        String::new(),
        format!(
            "Ebb found **{}** stale rule{}",
            field(counts, "stale"),
            plural("stale")
        ),
        format!(
            "and **{}** rule{} that turn stale within {}",
            field(counts, "staleSoon"),
            plural("staleSoon"),
            field(result, "soonWithin")
        ),
        format!("(as of `{}`).", field(result, "asOf")),
        String::new(),
        "Replay the evidence gates for the rule. A passing run updates `provenance.reviewedAt` and resets the due day."
            .to_owned(),
        "Refresh the recorded evidence first when a gate reports a gap.".to_owned(),
        String::new(),
    ];
    let (stale, soon) = (list(result, "stale"), list(result, "staleSoon"));
    if !stale.is_empty() {
        lines.extend(["## Stale".to_owned(), String::new()]);
        for entry in stale {
            lines.push(format!(
                "- [ ] `{}` — verified `{}` ({}d old, window {}d)",
                field(entry, "ruleId"),
                field(entry, "reviewedAt"),
                field(entry, "ageDays"),
                field(entry, "maxReviewAgeDays")
            ));
        }
        lines.push(String::new());
    }
    if !soon.is_empty() {
        lines.extend(["## Turning stale soon".to_owned(), String::new()]);
        for entry in soon {
            lines.push(format!(
                "- [ ] `{}` — verified `{}` (stale in {}d)",
                field(entry, "ruleId"),
                field(entry, "reviewedAt"),
                field(entry, "daysUntilStale")
            ));
        }
        lines.push(String::new());
    }
    if stale.is_empty() && soon.is_empty() {
        lines.extend(["No rules need re-verification.".to_owned(), String::new()]);
    }
    lines.push(format!(
        "Generated by `stale()` on `{}`.",
        field(result, "asOf")
    ));
    lines.join("\n")
}

/// shields.io endpoint JSON for the stale-rules badge.
pub fn stale_badge_endpoint(result: &Value) -> Value {
    let count = &result["counts"]["stale"];
    json!({
        "schemaVersion": 1,
        "label": "stale rules",
        "message": js_string(Some(count)),
        "color": if *count == 0 { "3F6E66" } else { "B35B48" },
    })
}
