//! Stub for `src/conformance/consumer.ts`.
//!
//! Types to port: Vector.

use crate::errors::EbbError;
use serde_json::Value;

/// TS: `runConsumer(command: readonly [string, ...string[]], vectors: readonly Vector[], options: { timeoutMs?: number; schemes?: readonly string[]; profiles?: readonly string[] } = {}): Promise<Result[]>`
pub fn run_consumer(
    _command: &Value,
    _vectors: &[Value],
    _options: Option<&Value>,
) -> Result<Vec<crate::types::result::CheckResult>, EbbError> {
    todo!()
}
