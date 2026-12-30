//! Stub for `src/cli/line-states.ts`.

use crate::errors::EbbError;
use serde_json::Value;

/// TS: `readLineStates(file: string, subjects: readonly string[]): Promise<ReleaseLineState[]>`
pub fn read_line_states(_file: &str, _subjects: &[String]) -> Result<Vec<Value>, EbbError> {
    todo!()
}
