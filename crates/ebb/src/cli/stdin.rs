//! Stub for `src/cli/stdin.ts`.

use crate::errors::EbbError;
use serde_json::Value;

/// TS: `readStream(stream: AsyncIterable<string | Buffer>): Promise<string>`
pub fn read_stream(_stream: &Value) -> Result<String, EbbError> {
    todo!()
}
