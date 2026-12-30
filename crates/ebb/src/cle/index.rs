//! Stub for `src/cle/index.ts`.
//!
//! Types to port: CleRead.

use crate::errors::EbbError;
use serde_json::Value;

/// TS: `readCle(input: unknown, options: ReadLifecycleDocumentOptions): CleRead`
pub fn read_cle(_input: &Value, _options: &Value) -> Result<Value, EbbError> {
    todo!()
}
