//! Ported from `tools/importers/vendor-lines.ts`.

use serde_json::{Value, json};

/// A draft rule for one release line a vendor page dates.
#[allow(clippy::too_many_arguments)]
pub fn vendor_line_rule(
    ecosystem: &str,
    purl: &str,
    id: &str,
    name: &str,
    line: &str,
    deadline: &str,
    today: &str,
    source: &Value,
    effective_event: Option<&str>,
) -> Value {
    let effective = effective_event.unwrap_or("end-of-life");
    let values: Vec<f64> = line
        .split('.')
        .map(|part| {
            if part.is_empty() {
                0.0
            } else {
                part.parse().unwrap_or(f64::NAN)
            }
        })
        .collect();
    let mut next = values.clone();
    if let Some(last) = next.last_mut() {
        *last += 1.0;
    }
    let database = ecosystem == "database";
    let bound = |parts: &[f64]| {
        let mut parts: Vec<String> = parts
            .iter()
            .map(|n| {
                if n.is_nan() {
                    "NaN".to_owned()
                } else {
                    n.to_string()
                }
            })
            .collect();
        if !database {
            parts.resize(parts.len().max(3), "0".to_owned());
            parts.truncate(3);
        }
        parts.join(".")
    };
    let scheduled =
        deadline >= today && (effective == "end-of-life" || effective == "end-of-support");
    let phase = effective.replace('-', " ");
    let title = source["title"].as_str().unwrap_or("undefined");
    let scheme = if database { "intdot" } else { "semver" };
    json!({
        "id": id,
        "ecosystem": ecosystem,
        "purl": purl,
        "vers": format!("vers:{scheme}/>={}|<{}", bound(&values), bound(&next)),
        "event": if scheduled { "scheduled-end-of-life" } else { effective },
        "deadline": deadline,
        "title": format!("{name} {line} {phase}"),
        "summary": format!("{title} gives {deadline} as the {phase} date for {name} {line}."),
        "severity": if scheduled || effective == "end-of-active-support" { "low" } else { "high" },
        "sources": [source],
    })
}

/// Distinct phases can share one range. The evidence gates verify each phase's date.
pub fn vendor_phase_pair(left: &Value, right: &Value) -> bool {
    let day = |rule: &Value| {
        rule["deadline"]
            .as_str()
            .filter(|d| !d.is_empty())
            .map(str::to_owned)
    };
    let (Some(left_day), Some(right_day)) = (day(left), day(right)) else {
        return false;
    };
    if left["purl"] != right["purl"] || left["vers"] != right["vers"] {
        return false;
    }
    let (first, last) = if left_day < right_day {
        (left, right)
    } else {
        (right, left)
    };
    // Rails can end bug fixes and security fixes on the same day, as it did for 8.0.
    if left["purl"] == "pkg:gem/rails" {
        let (active, security) = if left["event"] == "end-of-active-support" {
            (left, right)
        } else {
            (right, left)
        };
        return active["event"] == "end-of-active-support"
            && (security["event"] == "scheduled-end-of-life"
                || security["event"] == "end-of-life")
            && day(active) <= day(security);
    }
    if left_day == right_day {
        return false;
    }
    if left["purl"] == "pkg:generic/debian" {
        return first["event"] == "end-of-active-support"
            && (last["event"] == "scheduled-end-of-life" || last["event"] == "end-of-life");
    }
    if left["purl"] == "pkg:generic/aws-rds/postgres" {
        return (first["event"] == "scheduled-end-of-life" || first["event"] == "end-of-support")
            && last["event"] == "end-of-extended-support";
    }
    false
}
