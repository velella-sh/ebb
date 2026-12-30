//! Stub for `src/result.ts`.
//!
//! Types to port: ResultStatus, ResultEvent, ResultMatch, Result.
//!
//! Data to port: RESULT_SCHEMA_VERSION, resultStatuses.

use crate::errors::EbbError;

/// TS: `daysLeft(date: string | null, asOf: string): number | null`
pub fn days_left(_date: Option<&str>, _as_of: &str) -> Result<Option<f64>, EbbError> {
    todo!()
}
