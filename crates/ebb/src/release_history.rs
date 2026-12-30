//! Stub for `src/release-history.ts`.
//!
//! Types to port: ReleaseHistoryLine, ReleaseHistory, ProductReleaseHistory.

use crate::errors::EbbError;
use serde_json::Value;

/// TS: `releaseHistoryFor(purl: string | null, asOf?: string): ProductReleaseHistory`
pub fn release_history_for(_purl: Option<&str>, _as_of: Option<&str>) -> Result<Value, EbbError> {
    todo!()
}
