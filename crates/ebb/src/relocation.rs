//! Stub for `src/relocation.ts`.
//!
//! Types to port: RelocationStep.

use crate::errors::EbbError;
use serde_json::Value;

/// TS: `followRelocations(from: { purl: string; version: string }, step: (purl: string, version: string) => RelocationStep | "missing-pom" | undefined): { item: ReplacementItem | undefined; path: RelocationPath }`
pub fn follow_relocations(_from: &Value, _step: &Value) -> Result<Value, EbbError> {
    todo!()
}
