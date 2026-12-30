//! Stub for `src/cpe.ts`.

use crate::errors::EbbError;
use serde_json::Value;

/// TS: `cpeFields(input: string): string[] | undefined`
pub fn cpe_fields(_input: &str) -> Result<Option<Vec<String>>, EbbError> {
    todo!()
}

/// TS: `isCpeInput(input: string): boolean`
pub fn is_cpe_input(_input: &str) -> Result<bool, EbbError> {
    todo!()
}

/// TS: `resolveCpe(input: string): { purl?: string; version?: string }`
pub fn resolve_cpe(_input: &str) -> Result<Value, EbbError> {
    todo!()
}
