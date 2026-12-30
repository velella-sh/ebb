//! Stub for `src/sbom/detect.ts`.
//!
//! Types to port: SbomFamily, DetectedSbom.

use crate::errors::EbbError;
use serde_json::Value;

/// TS: `detectSbom(document: JsonRecord): DetectedSbom | undefined`
pub fn detect_sbom(_document: &Value) -> Result<Option<Value>, EbbError> {
    todo!()
}
