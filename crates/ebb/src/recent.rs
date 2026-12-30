//! Stub for `src/recent.ts`.
//!
//! Types to port: RecentItem, RecentOptions, RecentResult.

use crate::errors::EbbError;
use serde_json::Value;

/// TS: `computeSinceDate(within: string | number | undefined, asOf: string): { span: string; since: string }`
pub fn compute_since_date(_within: &Value, _as_of: &str) -> Result<Value, EbbError> {
    todo!()
}

/// TS: `recent(options: RecentOptions = {}): RecentResult`
pub fn recent(_options: Option<&Value>) -> Result<Value, EbbError> {
    todo!()
}
