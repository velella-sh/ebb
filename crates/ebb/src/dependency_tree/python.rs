//! Stub for `src/dependency-tree/python.ts`.

use crate::errors::EbbError;
use serde_json::Value;

/// TS: `pythonMarker(marker: string, environment: Readonly<Record<string, string>>): Outcome`
pub fn python_marker(_marker: &str, _environment: &Value) -> Result<Value, EbbError> {
    todo!()
}
