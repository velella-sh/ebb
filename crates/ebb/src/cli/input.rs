//! Stub for `src/cli/input.ts`.

use crate::errors::EbbError;
use serde_json::Value;

/// TS: `extractPurlAndVersion(purlInput: string, explicitVersion?: string): { purl: string; version?: string | undefined }`
pub fn extract_purl_and_version(
    _purl_input: &str,
    _explicit_version: Option<&str>,
) -> Result<Value, EbbError> {
    todo!()
}

/// TS: `parseCheckAllInput(content: string): CheckAllItem[]`
pub fn parse_check_all_input(
    _content: &str,
) -> Result<Vec<crate::types::result::CheckAllItem>, EbbError> {
    todo!()
}
