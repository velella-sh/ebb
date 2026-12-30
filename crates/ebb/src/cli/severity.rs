//! Stub for `src/cli/severity.ts`.
//!
//! Data to port: SEVERITY_LEVELS.

use crate::errors::EbbError;

/// TS: `shouldFail(status: string, threshold: string = "deprecated"): boolean`
pub fn should_fail(_status: &str, _threshold: Option<&str>) -> Result<bool, EbbError> {
    todo!()
}
