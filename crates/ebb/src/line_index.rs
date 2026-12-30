//! Stub for `src/line-index.ts`.
//!
//! Types to port: LineIndex.

use crate::errors::EbbError;
use serde_json::Value;

/// TS: `openLineIndex(bytes: Uint8Array): Promise<LineIndex>`
pub fn open_line_index(_bytes: &[u8]) -> Result<Value, EbbError> {
    todo!()
}
