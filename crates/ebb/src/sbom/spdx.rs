//! Stub for `src/sbom/spdx.ts`.

use crate::errors::EbbError;
use serde_json::Value;

/// TS: `enrichSpdx(document: JsonRecord, summary: SbomSummary, timestamp: string, spdx3Version: string | undefined, options: EnrichSbomOptions): void`
pub fn enrich_spdx(
    _document: &Value,
    _summary: &Value,
    _timestamp: &str,
    _spdx3_version: Option<&str>,
    _options: &Value,
) -> Result<(), EbbError> {
    todo!()
}
