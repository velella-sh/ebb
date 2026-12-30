//! Stub for `src/validate/semantic.ts`.

use crate::errors::EbbError;
use serde_json::Value;

/// TS: `declarationRangesOverlap(first: VersRange, second: VersRange): boolean`
pub fn declaration_ranges_overlap(_first: &Value, _second: &Value) -> Result<bool, EbbError> {
    todo!()
}

/// TS: `declarationSemantics(doc: Declaration): Issue[]`
pub fn declaration_semantics(_doc: &Value) -> Result<Vec<Value>, EbbError> {
    todo!()
}
