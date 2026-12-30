//! Stub for `src/vers/semver.ts`.
//!
//! Data to port: semverScheme.

use crate::errors::EbbError;
use serde_json::Value;

/// TS: `semverRelease(version: string)`
pub fn semver_release(_version: &str) -> Result<Value, EbbError> {
    todo!()
}

/// TS: `isValidStrictSemver(value: string): boolean`
pub fn is_valid_strict_semver(_value: &str) -> Result<bool, EbbError> {
    todo!()
}

/// TS: `compareStrictSemver(left: string, right: string): number`
pub fn compare_strict_semver(_left: &str, _right: &str) -> Result<f64, EbbError> {
    todo!()
}
