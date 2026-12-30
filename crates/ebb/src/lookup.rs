//! Stub for `src/lookup.ts`.
//!
//! Types to port: LookupError (an error: use EbbError or a local type), LookupFinding, LookupResult.
//!
//! Data to port: LOOKUP_SCHEMA_VERSION.

use crate::errors::EbbError;
use serde_json::Value;

/// TS: `lookupProduct(name: string, version?: string): Promise<LookupResult>`
pub fn lookup_product(_name: &str, _version: Option<&str>) -> Result<Value, EbbError> {
    todo!()
}

/// TS: `renderLookupText(result: LookupResult): string`
pub fn render_lookup_text(_result: &Value) -> Result<String, EbbError> {
    todo!()
}
