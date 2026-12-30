//! Ported from `src/result.ts`. The result types are in `types/result.rs`.

use crate::errors::{EbbError, EbbErrorCode};
use crate::registry::day_number;

pub use crate::types::result::{RESULT_SCHEMA_VERSION, ResultStatus};

pub(crate) fn invalid_date(value: &str) -> EbbError {
    EbbError::new(
        EbbErrorCode::InvalidDate,
        format!("\"{value}\" is not a date (YYYY-MM-DD)."),
    )
}

/// The day number of a real `YYYY-MM-DD` day.
pub(crate) fn require_day(value: &str) -> Result<i64, EbbError> {
    day_number(value).ok_or_else(|| invalid_date(value))
}

/// Whole UTC days from `as_of` until `date`; `None` when past or undated.
pub fn days_left(date: Option<&str>, as_of: &str) -> Result<Option<i64>, EbbError> {
    let from = require_day(as_of)?;
    let Some(date) = date else { return Ok(None) };
    let to = require_day(date)?;
    Ok((to > from).then(|| to - from))
}
