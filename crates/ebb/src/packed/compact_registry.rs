//! Stub for `src/packed/compact-registry.ts`.
//!
//! Types to port: CompactRegistry.

use crate::errors::EbbError;
use serde_json::Value;

/// TS: `decodeRegistryRule(value: unknown, strings: readonly string[]): unknown`
pub fn decode_registry_rule(_value: &Value, _strings: &[String]) -> Result<Value, EbbError> {
    todo!()
}

/// TS: `decodeRegistry(value: unknown): unknown`
pub fn decode_registry(_value: &Value) -> Result<Value, EbbError> {
    todo!()
}
