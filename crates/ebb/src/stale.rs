//! Stub for `src/stale.ts`.
//!
//! Types to port: StaleOptions, StaleFinding, StaleResult, ParsedDaySpan.
//!
//! Data to port: STALE_SCHEMA_VERSION, DEFAULT_STALE_SOON_DAYS, STALE_ISSUE_MARKER.

use crate::errors::EbbError;
use serde_json::Value;

/// TS: `parseDaySpan(value: string | number, label: string, asOf?: string): ParsedDaySpan`
pub fn parse_day_span(
    _value: &Value,
    _label: &str,
    _as_of: Option<&str>,
) -> Result<Value, EbbError> {
    todo!()
}

/// TS: `staleOn(reviewedAt: string, maxReviewAgeDays: number): string`
pub fn stale_on(_reviewed_at: &str, _max_review_age_days: f64) -> Result<String, EbbError> {
    todo!()
}

/// TS: `stale(options: StaleOptions = {}): StaleResult`
pub fn stale(_options: Option<&Value>) -> Result<Value, EbbError> {
    todo!()
}

/// TS: `formatStaleIssueTitle(result: StaleResult): string`
pub fn format_stale_issue_title(_result: &Value) -> Result<String, EbbError> {
    todo!()
}

/// TS: `formatStaleText(result: StaleResult): string`
pub fn format_stale_text(_result: &Value) -> Result<String, EbbError> {
    todo!()
}

/// TS: `formatStaleIssueBody(result: StaleResult): string`
pub fn format_stale_issue_body(_result: &Value) -> Result<String, EbbError> {
    todo!()
}

/// TS: `staleBadgeEndpoint(result: StaleResult): { schemaVersion: 1; label: string; message: string; color: string; }`
pub fn stale_badge_endpoint(_result: &Value) -> Result<Value, EbbError> {
    todo!()
}
