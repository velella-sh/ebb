//! Stub for `src/purl.ts`.
//!
//! Types to port: PackageUrl, PurlError (an error: use EbbError or a local type).
//!
//! Data to port: SUPPORT_CONTEXT_QUALIFIER_KEYS.

use crate::errors::EbbError;
use serde_json::Value;

/// TS: `supportContextQualifiers(purl: PackageUrl): Record<string, string> | undefined`
pub fn support_context_qualifiers(_purl: &Value) -> Result<Option<Value>, EbbError> {
    todo!()
}

/// TS: `parsePurl(value: string): PackageUrl`
pub fn parse_purl(_value: &str) -> Result<Value, EbbError> {
    todo!()
}

/// TS: `formatPurl(purl: PackageUrl): string`
pub fn format_purl(_purl: &Value) -> Result<String, EbbError> {
    todo!()
}

/// TS: `normalizePurl(value: string): string`
pub fn normalize_purl(_value: &str) -> Result<String, EbbError> {
    todo!()
}

/// TS: `purlIdentity(value: string | PackageUrl): string`
pub fn purl_identity(_value: &Value) -> Result<String, EbbError> {
    todo!()
}
