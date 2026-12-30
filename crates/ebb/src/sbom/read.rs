//! Stub for `src/sbom/read.ts`.
//!
//! Types to port: SbomComponent, SbomReadResult, ReadSbomOptions.

use crate::errors::EbbError;
use serde_json::Value;

/// TS: `readSbom(input: unknown, options: ReadSbomOptions = {}): SbomReadResult`
pub fn read_sbom(_input: &Value, _options: Option<&Value>) -> Result<Value, EbbError> {
    todo!()
}
