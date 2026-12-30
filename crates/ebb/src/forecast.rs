//! Ported from `src/forecast.ts`.

use indexmap::{IndexMap, IndexSet};
use serde_json::{Value, json};

use crate::errors::{EbbError, EbbErrorCode};
use crate::purl::locale_compare;
use crate::registry::{deadline_for_version, js_number, parse_day};
use crate::types::domain::{LifecycleFinding, LifecycleScan};
use crate::types::registry::RegistryRule;
pub use crate::upcoming::{add_days, add_months};

pub const DEFAULT_FORECAST_MONTHS: f64 = 12.0;
pub const MAX_FORECAST_MONTHS: f64 = 36.0;

fn finding_refs<'a>(findings: impl IntoIterator<Item = &'a &'a LifecycleFinding>) -> Vec<Value> {
    findings
        .into_iter()
        .map(|finding| {
            let mut found = json!({ "id": finding.id, "path": finding.location.path });
            if let Some(line) = finding.location.line {
                found["line"] = line.into();
            }
            found
        })
        .collect()
}

fn text<'a>(value: &'a Value, key: &str) -> &'a str {
    value[key].as_str().unwrap_or_default()
}

/// What reaches a dated end of life between `today` and `months` later. Reads no clock.
pub fn build_forecast(
    result: &LifecycleScan,
    rules: &[RegistryRule],
    today: &str,
    months: Option<f64>,
) -> Result<Value, EbbError> {
    if parse_day(today).is_none() {
        return Err(EbbError::new(
            EbbErrorCode::InvalidDate,
            format!("\"{today}\" is not a date (YYYY-MM-DD)."),
        ));
    }
    let months = months.unwrap_or(DEFAULT_FORECAST_MONTHS);
    let until = add_months(today, months)?;
    let in_window =
        |date: &str| parse_day(date).is_some() && date >= today && date <= until.as_str();

    let mut by_rule: IndexMap<&str, Vec<&LifecycleFinding>> = IndexMap::new();
    for finding in &result.findings {
        by_rule.entry(&finding.rule_id).or_default().push(finding);
    }

    let mut events = Vec::new();
    for rule in rules {
        let lines: Option<Vec<String>> = match &rule.release_line_deadlines {
            Some(lines) => Some(lines.values().cloned().collect()),
            None => rule
                .extensions
                .get("x-release-line-deadlines")
                .and_then(Value::as_object)
                .map(|lines| {
                    lines
                        .values()
                        .filter_map(|date| date.as_str().map(str::to_owned))
                        .collect()
                }),
        };
        let per_line = lines.is_some();
        let dates: Vec<String> = match lines {
            Some(lines) => lines
                .into_iter()
                .collect::<IndexSet<_>>()
                .into_iter()
                .collect(),
            None => rule.deadline.iter().cloned().collect(),
        };
        let findings = by_rule.get(rule.id.as_str()).map_or(&[][..], Vec::as_slice);
        for date in dates.iter().filter(|date| in_window(date)) {
            let affected = findings.iter().filter(|finding| {
                !per_line
                    || finding.version.as_deref().is_some_and(|version| {
                        deadline_for_version(rule, version).as_deref() == Some(date)
                    })
            });
            events.push(json!({
                "date": date,
                "ruleId": rule.id,
                "ecosystem": rule.ecosystem,
                "title": rule.title,
                "severity": rule.severity,
                "source": rule.sources.first().map_or("", |source| source.url.as_str()),
                "findings": finding_refs(affected),
            }));
        }
    }
    // Findings whose rule is not loaded carry their own deadline.
    let known: IndexSet<&str> = rules.iter().map(|rule| rule.id.as_str()).collect();
    for (rule_id, findings) in &by_rule {
        let first = findings[0];
        let Some(date) = first.deadline.as_deref() else {
            continue;
        };
        if known.contains(rule_id) || !in_window(date) {
            continue;
        }
        events.push(json!({
            "date": date,
            "ruleId": rule_id,
            "ecosystem": first.detector,
            "title": first.title,
            "severity": first.severity,
            "source": first.sources.first().map_or("", |source| source.url.as_str()),
            "findings": finding_refs(findings),
        }));
    }
    events.sort_by(|left, right| {
        locale_compare(text(left, "date"), text(right, "date"))
            .then_with(|| locale_compare(text(left, "ruleId"), text(right, "ruleId")))
    });

    let total = events.len();
    let affecting = events
        .iter()
        .filter(|event| event["findings"].as_array().is_some_and(|f| !f.is_empty()))
        .count();
    let mut groups: Vec<(String, Vec<Value>)> = Vec::new();
    for event in events {
        let month: String = text(&event, "date").chars().take(7).collect();
        match groups.last_mut() {
            Some((last, events)) if *last == month => events.push(event),
            _ => groups.push((month, vec![event])),
        }
    }
    let months: Value = serde_json::from_str(&js_number(months)).unwrap_or(Value::Null);
    Ok(json!({
        "schemaVersion": "ebb.forecast.v1",
        "root": result.root,
        "today": today,
        "until": until,
        "months": months,
        "groups": groups
            .into_iter()
            .map(|(month, events)| json!({ "month": month, "events": events }))
            .collect::<Vec<_>>(),
        "affecting": affecting,
        "total": total,
    }))
}

fn list(value: &Value) -> impl Iterator<Item = &Value> {
    value.as_array().into_iter().flatten()
}

pub fn render_forecast_text(forecast: &Value) -> Result<String, EbbError> {
    let months = &forecast["months"];
    let mut lines = vec![
        format!(
            "Forecast from {} to {} ({months} month{})",
            text(forecast, "today"),
            text(forecast, "until"),
            if months.as_f64() == Some(1.0) {
                ""
            } else {
                "s"
            }
        ),
        String::new(),
    ];
    let mut any = false;
    for group in list(&forecast["groups"]) {
        let events: Vec<&Value> = list(&group["events"])
            .filter(|event| list(&event["findings"]).next().is_some())
            .collect();
        if events.is_empty() {
            continue;
        }
        any = true;
        lines.push(text(group, "month").to_owned());
        for event in events {
            lines.push(format!(
                "  {}  {} [{}] ({})",
                text(event, "date"),
                text(event, "title"),
                text(event, "severity"),
                text(event, "ruleId")
            ));
            for finding in list(&event["findings"]) {
                let line = finding["line"]
                    .as_u64()
                    .map_or_else(String::new, |line| format!(":{line}"));
                lines.push(format!("    {}{line}", text(finding, "path")));
            }
        }
        lines.push(String::new());
    }
    if !any {
        lines.push("Nothing in this repository reaches a dated end of life in this window.".into());
    }
    let others =
        forecast["total"].as_i64().unwrap_or(0) - forecast["affecting"].as_i64().unwrap_or(0);
    lines.push(format!(
        "{others} other dated event{} in the window do not affect this repository; --json lists them.",
        if others == 1 { "" } else { "s" }
    ));
    Ok(lines.join("\n"))
}
