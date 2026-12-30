//! Stub for `src/upcoming.ts`.
//!
//! Types to port: UpcomingError (an error: use EbbError or a local type), UpcomingItem, UpcomingOptions, UpcomingResult, ParsedWithin.

use crate::errors::EbbError;
use serde_json::Value;

/// TS: `addDays(date: string, days: number): string`
pub fn add_days(_date: &str, _days: f64) -> Result<String, EbbError> {
    todo!()
}

/// TS: `addMonths(date: string, months: number): string`
pub fn add_months(_date: &str, _months: f64) -> Result<String, EbbError> {
    todo!()
}

/// TS: `parseWithinWindow(within: string | number | undefined, asOf: string): ParsedWithin`
pub fn parse_within_window(_within: &Value, _as_of: &str) -> Result<Value, EbbError> {
    todo!()
}

/// TS: `upcoming(options: UpcomingOptions = {}): UpcomingResult`
pub fn upcoming(_options: Option<&Value>) -> Result<Value, EbbError> {
    todo!()
}
