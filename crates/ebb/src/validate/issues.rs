//! Stub for `src/validate/issues.ts`.
//!
//! Types to port: Issue, SchemaError, SchemaValidator.

use crate::errors::EbbError;
use serde_json::Value;

/// TS: `standaloneValidators()`
pub fn standalone_validators() -> Result<Value, EbbError> {
    todo!()
}

/// TS: `pointerSegment(value: string)`
pub fn pointer_segment(_value: &str) -> Result<Value, EbbError> {
    todo!()
}

/// TS: `errorPointer({ instancePath, params }: SchemaError): string`
pub fn error_pointer(_context: &Value) -> Result<String, EbbError> {
    todo!()
}
