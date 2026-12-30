//! Ported from `src/package-maintenance.ts`.

use serde_json::Value;

use crate::errors::{EbbError, EbbErrorCode};
use crate::purl::js_cmp;
use crate::registry::parse_day;

/// `finished`, `abandoned` or `unknown`, from recorded evidence. Silence and conflicts are unknown.
pub fn classify_package_maintenance(
    evidence: &[Value],
    as_of: Option<&str>,
) -> Result<&'static str, EbbError> {
    if as_of.is_some_and(|day| parse_day(day).is_none()) {
        return Err(EbbError::new(
            EbbErrorCode::InvalidDate,
            "options.asOf must be a UTC day written as YYYY-MM-DD.",
        ));
    }
    let mut finished = false;
    let mut abandoned = false;
    for observation in evidence {
        let observed = observation["observedAt"].as_str().unwrap_or_default();
        if parse_day(observed).is_none()
            || as_of.is_some_and(|as_of| js_cmp(observed, as_of).is_gt())
        {
            continue;
        }
        match observation["kind"].as_str() {
            Some("feature-complete-with-maintenance") => finished = true,
            Some("registry-abandoned" | "maintainer-ended-maintenance") => abandoned = true,
            _ => {}
        }
    }
    Ok(match (finished, abandoned) {
        (true, false) => "finished",
        (false, true) => "abandoned",
        _ => "unknown",
    })
}
