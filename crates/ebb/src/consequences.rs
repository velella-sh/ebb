//! Ported from `src/consequences.ts`. Milestones stay `Value`s, so their keys keep TypeScript's order.

use chrono::{Datelike, NaiveDate};
use indexmap::IndexMap;
use serde_json::{Map, Value, json};

use crate::errors::{EbbError, EbbErrorCode};
use crate::purl::js_cmp;
use crate::registry::parse_day;
use crate::types::registry::LifecycleEvent;

fn invalid(message: String) -> EbbError {
    EbbError::new(EbbErrorCode::InvalidDate, message)
}

fn last_day_of_month(month: &str) -> Option<String> {
    let (year, month) = month.split_once('-')?;
    let (mut year, month): (i32, u32) = (year.parse().ok()?, month.parse().ok()?);
    // `Date.UTC` reads the years 0 to 99 as 1900 to 1999.
    if (0..=99).contains(&year) {
        year += 1900;
    }
    let next = NaiveDate::from_ymd_opt(year + i32::from(month == 12), month % 12 + 1, 1)?;
    let last = next.pred_opt()?;
    Some(format!(
        "{:04}-{:02}-{:02}",
        last.year(),
        last.month(),
        last.day()
    ))
}

/// Effective first and last UTC days of a milestone boundary.
fn bounds(milestone: &Value) -> Result<(String, String), EbbError> {
    let day = |value: &Value| {
        value
            .as_str()
            .filter(|day| parse_day(day).is_some())
            .map(str::to_owned)
    };
    let range = &milestone["range"];
    if milestone["datePrecision"] == "range" && !range.is_null() {
        return match (day(&range["from"]), day(&range["to"])) {
            (Some(from), Some(to)) if !js_cmp(&from, &to).is_gt() => Ok((from, to)),
            _ => Err(invalid(format!(
                "Invalid consequence range {}..{}.",
                range["from"].as_str().unwrap_or("undefined"),
                range["to"].as_str().unwrap_or("undefined")
            ))),
        };
    }
    let date = milestone["date"].as_str().unwrap_or_default();
    if milestone["datePrecision"] == "month" {
        let start = format!("{date}-01");
        let end = crate::check_core::is_month(date)
            .then(|| parse_day(&start))
            .flatten()
            .and_then(|_| last_day_of_month(date));
        return match end {
            Some(end) => Ok((start, end)),
            None => Err(invalid(format!("Invalid consequence month \"{date}\"."))),
        };
    }
    match day(&milestone["date"]) {
        Some(date) => Ok((date.clone(), date)),
        None => Err(invalid(format!("Invalid consequence date \"{date}\"."))),
    }
}

fn event_status(event: &str) -> &'static str {
    match event {
        "deprecation" => "deprecated",
        "maintenance-end" | "security-end" | "billing" | "forced-upgrade" => "restricted",
        _ => "blocked",
    }
}

fn status_rank(status: &str) -> usize {
    [
        "available",
        "unknown",
        "uncertain",
        "deprecated",
        "restricted",
        "blocked",
    ]
    .iter()
    .position(|found| *found == status)
    .unwrap_or_default()
}

fn text<'a>(value: &'a Value, key: &str) -> &'a str {
    value[key].as_str().unwrap_or_default()
}

fn label(milestone: &Value) -> Result<String, EbbError> {
    let (start, end) = bounds(milestone)?;
    Ok(if start == end {
        start
    } else {
        format!("{start}..{end}")
    })
}

/// By effective day, then precision, then declaration order.
pub fn sort_consequence_milestones(milestones: Vec<Value>) -> Result<Vec<Value>, EbbError> {
    let mut keyed = Vec::new();
    for milestone in milestones {
        let start = bounds(&milestone)?.0;
        let rank = match text(&milestone, "datePrecision") {
            "month" => 1,
            "range" => 2,
            _ => 0,
        };
        keyed.push((start, rank, milestone));
    }
    keyed.sort_by(|a, b| js_cmp(&a.0, &b.0).then(a.1.cmp(&b.1)));
    Ok(keyed
        .into_iter()
        .map(|(_, _, milestone)| milestone)
        .collect())
}

/// Operation states from evaluated milestones.
pub fn summarize_consequence_operations(
    milestones: &[Value],
    as_of: Option<&str>,
) -> Result<Vec<Value>, EbbError> {
    let mut groups: IndexMap<(&str, &str), Vec<&Value>> = IndexMap::new();
    for milestone in milestones {
        groups
            .entry((text(milestone, "operation"), text(milestone, "scope")))
            .or_default()
            .push(milestone);
    }
    let state =
        |operation: &str, scope: &str, status: &str, evidence: Vec<&str>, reason: String| {
            json!({
                "operation": operation, "scope": scope, "status": status,
                "evidence": evidence, "reason": reason,
            })
        };
    let mut operations = Vec::new();
    for ((operation, scope), items) in groups {
        let Some(as_of) = as_of else {
            operations.push(state(
                operation,
                scope,
                "unknown",
                items.iter().map(|item| text(item, "id")).collect(),
                "No reference day was supplied; operation status was not evaluated.".to_owned(),
            ));
            continue;
        };
        let mut chosen = "available";
        let mut evidence: Vec<&str> = Vec::new();
        let mut reason = String::new();
        let mut pending = Vec::new();
        for milestone in &items {
            let (start, end) = bounds(milestone)?;
            let id = text(milestone, "id");
            let event = text(milestone, "event");
            if js_cmp(as_of, &start).is_lt() {
                pending.push(id);
                continue;
            }
            let inside = milestone["datePrecision"] != "day" && !js_cmp(as_of, &end).is_gt();
            // A conditional charge or forced action depends on enrollment the caller has not proven.
            let conditional = milestone["projection"] == "conditional"
                && (event == "billing" || event == "forced-upgrade");
            let status = if inside || conditional {
                "uncertain"
            } else {
                event_status(event)
            };
            if status == "uncertain" {
                if status_rank("uncertain") > status_rank(chosen) {
                    chosen = "uncertain";
                    evidence = vec![id];
                    reason = if inside {
                        format!("Boundary {event} is uncertain within {start}..{end} ({id}).")
                    } else {
                        format!(
                            "Conditional {event} from {} applies only if its conditions hold ({id}).",
                            label(milestone)?
                        )
                    };
                } else if chosen == "uncertain" {
                    evidence.push(id);
                }
                continue;
            }
            if status_rank(status) > status_rank(chosen) {
                chosen = status;
                evidence = vec![id];
                reason = format!("{event} applies on {} ({id}).", label(milestone)?);
            } else if status == chosen {
                evidence.push(id);
            }
        }
        if chosen == "available" {
            let mut labels = Vec::new();
            for milestone in &items {
                labels.push(format!(
                    "{} on {} ({})",
                    text(milestone, "event"),
                    label(milestone)?,
                    text(milestone, "id")
                ));
            }
            reason = if pending.is_empty() {
                chosen = "unknown";
                "No documented boundary establishes availability.".to_owned()
            } else {
                format!(
                    "Documented boundary: {}; the operation remains available before that date.",
                    labels.join("; ")
                )
            };
            evidence = pending;
        }
        operations.push(state(operation, scope, chosen, evidence, reason));
    }
    Ok(operations)
}

/// The source of a milestone: the fields TypeScript copies, in its order. Empty optional fields are left out.
fn output_source(source: &Value, pointer: Value) -> Value {
    let mut out = Map::new();
    out.insert("title".to_owned(), source["title"].clone());
    out.insert("url".to_owned(), source["url"].clone());
    out.insert("pointer".to_owned(), pointer);
    for key in ["accessedAt", "archiveUrl", "archivedAt"] {
        if source[key].as_str().is_some_and(|value| !value.is_empty()) {
            out.insert(key.to_owned(), source[key].clone());
        }
    }
    out.into()
}

fn output_milestone(rule_id: &str, definition: &Value) -> Value {
    let mut out = Map::new();
    let id = format!("{rule_id}:{}", text(definition, "id"));
    out.insert("id".to_owned(), id.into());
    out.insert("ruleId".to_owned(), rule_id.into());
    let mut copy = |key: &str| {
        if let Some(value) = definition.get(key) {
            out.insert(key.to_owned(), value.clone());
        }
    };
    for key in [
        "event",
        "operation",
        "scope",
        "date",
        "range",
        "datePrecision",
        "projection",
    ] {
        copy(key);
    }
    let source = &definition["source"];
    out.insert(
        "source".to_owned(),
        output_source(source, source["pointer"].clone()),
    );
    if let Some(note) = definition.get("note") {
        out.insert("note".to_owned(), note.clone());
    }
    out.into()
}

/// The explicit consequence milestones of a rule, evaluated; `None` when it declares none.
pub fn evaluate_rule_consequences(
    rule: &Value,
    as_of: Option<&str>,
) -> Result<Option<Value>, EbbError> {
    let Some(definitions) = rule["consequences"].as_array().filter(|d| !d.is_empty()) else {
        return Ok(None);
    };
    let id = text(rule, "id");
    let milestones = sort_consequence_milestones(
        definitions
            .iter()
            .map(|definition| output_milestone(id, definition))
            .collect(),
    )?;
    let operations = summarize_consequence_operations(&milestones, as_of)?;
    Ok(Some(
        json!({ "milestones": milestones, "operations": operations }),
    ))
}

/// A milestone derived from a single deadline, documented or projected.
fn legacy_milestone(
    rule_id: &str,
    event: &str,
    deadline: &str,
    date_precision: Option<&str>,
    source: &Value,
    projected: bool,
) -> Value {
    let month = date_precision == Some("month");
    let date: String = if month {
        deadline.chars().take(7).collect()
    } else {
        deadline.to_owned()
    };
    let pointer = match &source["pointer"] {
        Value::Null => "rule".into(),
        pointer => pointer.clone(),
    };
    output_milestone(
        rule_id,
        &json!({
            "id": "legacy",
            "event": event,
            "operation": "use",
            "scope": "package",
            "date": date,
            "datePrecision": if month { "month" } else { "day" },
            "projection": if projected { "projected" } else { "documented" },
            "source": output_source(source, pointer),
            "note": "Derived from the legacy rule deadline; no separate operation milestones were documented.",
        }),
    )
}

/// The fallback for rules without structured consequences.
pub fn legacy_consequence_milestones(
    rule_id: &str,
    event: LifecycleEvent,
    deadline: Option<&str>,
    date_precision: Option<&str>,
    sources: &[Value],
    projected: bool,
) -> Result<Value, EbbError> {
    let (Some(deadline), Some(first)) = (deadline, sources.first()) else {
        return Ok(json!({ "milestones": [], "operations": [] }));
    };
    let mapped = if event == LifecycleEvent::Deprecated {
        "deprecation"
    } else {
        "maintenance-end"
    };
    let projected = projected || event == LifecycleEvent::ScheduledEndOfLife;
    let milestones = vec![legacy_milestone(
        rule_id,
        mapped,
        deadline,
        date_precision,
        first,
        projected,
    )];
    let operations = summarize_consequence_operations(&milestones, None)?;
    Ok(json!({ "milestones": milestones, "operations": operations }))
}

/// One fallback milestone from a `check()` match.
pub fn legacy_check_milestone(
    rule_id: &str,
    event: &str,
    date: Option<&str>,
    date_precision: Option<&str>,
    sources: &[Value],
) -> Option<Value> {
    let mapped = if event == "deprecated" {
        "deprecation"
    } else {
        "maintenance-end"
    };
    Some(legacy_milestone(
        rule_id,
        mapped,
        date?,
        date_precision,
        sources.first()?,
        event == "scheduled",
    ))
}
