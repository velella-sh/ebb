//! Stub for `src/support-statement.ts`.
//!
//! Data to port: supportStatements.

use crate::errors::EbbError;
use serde_json::Value;

/// TS: `judgeStatement(statement: SupportStatement | undefined, status: string, version: string)`
pub fn judge_statement(
    _statement: Option<&Value>,
    _status: &str,
    _version: &str,
) -> Result<Value, EbbError> {
    todo!()
}
