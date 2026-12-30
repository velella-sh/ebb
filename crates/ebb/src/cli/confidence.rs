//! Ported from `src/cli/confidence.ts`.

use serde_json::{Map, Value};

use crate::check_core::status_from_matches;

fn rank(confidence: &str) -> u8 {
    match confidence {
        "likely" => 2,
        "confirmed" => 3,
        _ => 1,
    }
}

pub fn filter_result_by_min_confidence(mut result: Value, min_confidence: Option<&str>) -> Value {
    let Some(minimum) = min_confidence.filter(|level| !level.is_empty()) else {
        return result;
    };
    let matches = result["matches"].as_array().cloned().unwrap_or_default();
    // Nothing to filter: keep `no-data` instead of turning it into `ok`.
    if matches.is_empty() {
        return result;
    }
    let minimum = rank(&minimum.to_lowercase());
    let kept: Vec<Value> = matches
        .into_iter()
        .filter(|found| rank(found["confidence"].as_str().unwrap_or("likely")) >= minimum)
        .collect();
    let status = if kept.is_empty() {
        "ok".to_owned()
    } else {
        status_from_matches(&kept).to_owned()
    };
    result["status"] = status.into();
    result["matches"] = kept.into();
    result
}

fn zeroes(keys: &[&str]) -> Map<String, Value> {
    keys.iter()
        .map(|key| ((*key).to_owned(), 0.into()))
        .collect()
}

fn add(counts: &mut Map<String, Value>, key: &str) {
    let next = counts.get(key).and_then(Value::as_u64).unwrap_or(0) + 1;
    counts.insert(key.to_owned(), next.into());
}

pub fn filter_check_all_by_min_confidence(
    mut outcome: Value,
    min_confidence: Option<&str>,
) -> Value {
    if min_confidence.is_none_or(str::is_empty) {
        return outcome;
    }
    let events = [
        "deprecated",
        "unsupported",
        "end-of-life",
        "removed",
        "scheduled",
    ];
    let mut by_status = zeroes(&[
        "ok",
        "deprecated",
        "unsupported",
        "end-of-life",
        "removed",
        "scheduled",
        "no-data",
    ]);
    let mut by_event = zeroes(&events);
    let results: Vec<Value> = outcome["results"]
        .as_array()
        .into_iter()
        .flatten()
        .map(|entry| {
            if entry["status"] == "error" {
                return entry.clone();
            }
            let checked = filter_result_by_min_confidence(entry.clone(), min_confidence);
            let status = checked["status"].as_str().unwrap_or_default();
            add(&mut by_status, status);
            if status != "ok" {
                for found in checked["matches"].as_array().into_iter().flatten() {
                    add(&mut by_event, found["event"].as_str().unwrap_or_default());
                }
            }
            checked
        })
        .collect();
    outcome["results"] = results.into();
    outcome["summary"]["byStatus"] = by_status.into();
    outcome["summary"]["byEvent"] = by_event.into();
    outcome
}
