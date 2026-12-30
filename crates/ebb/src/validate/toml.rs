//! Stub for `src/validate/toml.ts`.

use crate::errors::EbbError;
use serde_json::Value;

/// TS: `tomlSource(file: string, text: string): Source`
pub fn toml_source(_file: &str, _text: &str) -> Result<Value, EbbError> {
    todo!()
}
