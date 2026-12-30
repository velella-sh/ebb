//! Ported from `src/min-support.ts`. A scan stays a `Value`, so its keys keep their order.

use serde_json::Value;

use crate::errors::EbbError;
use crate::purl::js_cmp;
use crate::upcoming::add_days;

/// A warning, below the default `--fail-on high` gate.
const WARNING_SEVERITY: &str = "medium";

fn rank(severity: &str) -> Option<usize> {
    ["info", "low", "medium", "high", "critical"]
        .iter()
        .position(|found| *found == severity)
}

/// Raises each finding whose deadline falls from `today` through `today + days` to warning severity.
pub fn apply_min_support(result: &Value, days: u32, today: &str) -> Result<Value, EbbError> {
    let limit = add_days(today, f64::from(days))?;
    let mut result = result.clone();
    for finding in result["findings"].as_array_mut().into_iter().flatten() {
        let Some(deadline) = finding["deadline"].as_str().map(str::to_owned) else {
            continue;
        };
        let severity = finding["severity"].as_str().unwrap_or_default();
        if js_cmp(&deadline, today).is_lt()
            || js_cmp(&deadline, &limit).is_gt()
            || rank(severity) >= rank(WARNING_SEVERITY)
        {
            continue;
        }
        let summary = format!(
            "Support ends {deadline}, within {days} days. {}",
            finding["summary"].as_str().unwrap_or_default()
        );
        finding["severity"] = WARNING_SEVERITY.into();
        finding["summary"] = summary.into();
    }
    Ok(result)
}

/// A `--min-support-days` value: a whole number of days from 0 to 3650.
pub fn parse_min_support_days(value: &str) -> Option<u32> {
    if value.is_empty() || !value.bytes().all(|b| b.is_ascii_digit()) {
        return None;
    }
    value.parse().ok().filter(|days| *days <= 3650)
}
