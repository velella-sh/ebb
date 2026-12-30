//! Stub for `src/data-release-log.ts`.
//!
//! Types to port: ReleaseLogEntry, NewReleaseLogEntry, ReleaseLogError (an error: use EbbError or a local type).
//!
//! Data to port: RELEASE_LOG_SCHEMA, RELEASE_LOG_GENESIS.

use crate::errors::EbbError;
use serde_json::Value;

/// TS: `verifyReleaseLog(text: string): ReleaseLogEntry[]`
pub fn verify_release_log(_text: &str) -> Result<Vec<Value>, EbbError> {
    todo!()
}

/// TS: `appendReleaseLog(text: string, next: NewReleaseLogEntry): string`
pub fn append_release_log(_text: &str, _next: &Value) -> Result<String, EbbError> {
    todo!()
}

/// TS: `extendsReleaseLog(past: string, current: string): boolean`
pub fn extends_release_log(_past: &str, _current: &str) -> Result<bool, EbbError> {
    todo!()
}
