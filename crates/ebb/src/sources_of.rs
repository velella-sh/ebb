//! Stub for `src/sources-of.ts`.
//!
//! Types to port: SourceHealthStatus, SourceEntry, SourcesOfOptions, SourcesOfResult.

use crate::errors::EbbError;
use serde_json::Value;

/// TS: `sourcesOf(ruleId: string, options: SourcesOfOptions = {}): SourcesOfResult`
pub fn sources_of(_rule_id: &str, _options: Option<&Value>) -> Result<Value, EbbError> {
    todo!()
}
