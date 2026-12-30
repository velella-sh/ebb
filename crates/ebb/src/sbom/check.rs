//! Stub for `src/sbom/check.ts`.
//!
//! Types to port: CheckSbomOptions, CheckedSbomComponent, SbomCheckResult.

use crate::errors::EbbError;
use serde_json::Value;

/// TS: `checkSbom(input: unknown, options: CheckSbomOptions = {}): SbomCheckResult`
pub fn check_sbom(_input: &Value, _options: Option<&Value>) -> Result<Value, EbbError> {
    todo!()
}
