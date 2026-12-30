//! Stub for `src/sbom/index.ts`.
//!
//! Types to port: SbomFormat, EnrichSbomOptions.

use crate::errors::EbbError;
use serde_json::Value;

/// TS: `enrichSbom(input: unknown, format?: SbomFormat, now = new Date(), options: EnrichSbomOptions = {}): { document: JsonRecord; summary: SbomSummary }`
pub fn enrich_sbom(
    _input: &Value,
    _format: Option<&Value>,
    _now: Option<&Value>,
    _options: Option<&Value>,
) -> Result<Value, EbbError> {
    todo!()
}
