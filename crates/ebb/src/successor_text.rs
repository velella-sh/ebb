//! Stub for `src/successor-text.ts`.
//!
//! Types to port: SuccessorKind.
//!
//! Data to port: successorKinds.

use crate::errors::EbbError;
use serde_json::Value;

/// TS: `classifySuccessor(purl: string, replacement: string): SuccessorKind`
pub fn classify_successor(_purl: &str, _replacement: &str) -> Result<Value, EbbError> {
    todo!()
}

/// TS: `hasUnstructuredNamedSuccessor(rule: Record<string, unknown>): boolean`
pub fn has_unstructured_named_successor(_rule: &Value) -> Result<bool, EbbError> {
    todo!()
}
