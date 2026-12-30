//! Stub for `src/openeox/index.ts`.
//!
//! Types to port: OpenEoxRead.

use crate::errors::EbbError;
use serde_json::Value;

/// TS: `readOpenEox(input: unknown, options: ReadLifecycleDocumentOptions): OpenEoxRead`
pub fn read_open_eox(_input: &Value, _options: &Value) -> Result<Value, EbbError> {
    todo!()
}
