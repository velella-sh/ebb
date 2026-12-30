//! Stub for `src/packed/packed-index.ts`.
//!
//! Types to port: VerdictRule, PackedIndex.

use crate::errors::EbbError;
use serde_json::Value;

/// TS: `readPackedIndex(indexPath: string, registryPath: () => string)`
pub fn read_packed_index(_index_path: &str, _registry_path: &Value) -> Result<Value, EbbError> {
    todo!()
}
