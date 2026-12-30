//! Stub for `src/validate/discover.ts`.
//!
//! Types to port: Diagnostic.

use crate::errors::EbbError;
use serde_json::Value;

/// TS: `locate(source: Source, issue: Issue, prefix = ""): Diagnostic`
pub fn locate(_source: &Value, _issue: &Value, _prefix: Option<&Value>) -> Result<Value, EbbError> {
    todo!()
}

/// TS: `readSource(path: string, cwd: string, optional = false): Promise<Source | undefined>`
pub fn read_source(
    _path: &str,
    _cwd: &str,
    _optional: Option<&Value>,
) -> Result<Option<Value>, EbbError> {
    todo!()
}

/// TS: `discover(path: string, directory: boolean, cwd: string, validate: SchemaValidator, input?: Source): Promise<{ file: string; diagnostics: Diagnostic[] }>`
pub fn discover(
    _path: &str,
    _directory: bool,
    _cwd: &str,
    _validate: &Value,
    _input: Option<&Value>,
) -> Result<Value, EbbError> {
    todo!()
}
