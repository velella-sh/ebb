//! Stub for `src/mcp/tools/check.ts`.
//!
//! Data to port: checkTool.

use crate::errors::EbbError;
use serde_json::Value;

/// TS: `extractPurlAndVersion(purlInput: string, explicitVersion?: string): { purl: string; version?: string | undefined }`
pub fn extract_purl_and_version(
    _purl_input: &str,
    _explicit_version: Option<&str>,
) -> Result<Value, EbbError> {
    todo!()
}
