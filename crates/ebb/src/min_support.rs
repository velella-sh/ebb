//! Stub for `src/min-support.ts`.

use crate::errors::EbbError;
use serde_json::Value;

/// TS: `applyMinSupport(result: Scan, days: number, today: string): Scan`
pub fn apply_min_support(_result: &Value, _days: f64, _today: &str) -> Result<Value, EbbError> {
    todo!()
}

/// TS: `parseMinSupportDays(value: string): number | undefined`
pub fn parse_min_support_days(_value: &str) -> Result<Option<f64>, EbbError> {
    todo!()
}
