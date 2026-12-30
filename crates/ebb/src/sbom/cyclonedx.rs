//! Stub for `src/sbom/cyclonedx.ts`.

use crate::errors::EbbError;
use serde_json::Value;

/// TS: `enrichCycloneDx(document: JsonRecord, summary: SbomSummary, options: EnrichSbomOptions): void`
pub fn enrich_cyclone_dx(
    _document: &Value,
    _summary: &Value,
    _options: &Value,
) -> Result<(), EbbError> {
    todo!()
}
