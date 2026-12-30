//! Stub for `src/dependency-tree/semver-range.ts`.

use crate::errors::EbbError;
use serde_json::Value;

/// TS: `semverRange(range: string, cargo: boolean): Matcher | undefined`
pub fn semver_range(_range: &str, _cargo: bool) -> Result<Option<Value>, EbbError> {
    todo!()
}
