//! Stub for `src/vers/covers.ts`.

use crate::errors::EbbError;
use serde_json::Value;

/// TS: `coversAfter(range: VersRange, compare: (a: string, b: string) => number, boundary?: string): boolean`
pub fn covers_after(
    _range: &Value,
    _compare: &Value,
    _boundary: Option<&str>,
) -> Result<bool, EbbError> {
    todo!()
}
