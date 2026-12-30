//! Stub for `src/validate/locations.ts`.
//!
//! Types to port: Source, SourceError (an error: use EbbError or a local type).

use crate::errors::EbbError;
use serde_json::Value;

/// TS: `sourceLine(lines: Map<string, number>, pointer: string): number`
pub fn source_line(_lines: &Value, _pointer: &str) -> Result<f64, EbbError> {
    todo!()
}

/// TS: `jsonSource(file: string, text: string): Source`
pub fn json_source(_file: &str, _text: &str) -> Result<Value, EbbError> {
    todo!()
}
