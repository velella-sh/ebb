//! Stub for `src/export/ical.ts`.
//!
//! Types to port: ToICalOptions.

use crate::errors::EbbError;
use serde_json::Value;

/// TS: `latestReview(rules: readonly RegistryV2Rule[]): string`
pub fn latest_review(_rules: &[crate::types::registry::RegistryRule]) -> Result<String, EbbError> {
    todo!()
}

/// TS: `escapeICalText(value: string): string`
pub fn escape_i_cal_text(_value: &str) -> Result<String, EbbError> {
    todo!()
}

/// TS: `foldICalLine(line: string): string`
pub fn fold_i_cal_line(_line: &str) -> Result<String, EbbError> {
    todo!()
}

/// TS: `toICal(options: ToICalOptions = {}): string`
pub fn to_i_cal(_options: Option<&Value>) -> Result<String, EbbError> {
    todo!()
}
