//! Stub for `src/sbom/model.ts`.
//!
//! Types to port: SbomLifecycle, SbomSummary, Evidence, SbomRelease.
//!
//! Data to port: unmaintainedProfile.

use crate::errors::EbbError;
use serde_json::Value;

/// TS: `isEbbReference(url: unknown, comment: unknown): boolean`
pub fn is_ebb_reference(_url: &Value, _comment: &Value) -> Result<bool, EbbError> {
    todo!()
}

/// TS: `previousValue(reference: JsonRecord, key: string): string | undefined`
pub fn previous_value(_reference: &Value, _key: &str) -> Result<Option<String>, EbbError> {
    todo!()
}

/// TS: `evidenceComment(evidence: Evidence, added: string[] = []): string`
pub fn evidence_comment(_evidence: &Value, _added: Option<&[String]>) -> Result<String, EbbError> {
    todo!()
}

/// TS: `releaseOf(purl: unknown, version: unknown): SbomRelease | undefined`
pub fn release_of(_purl: &Value, _version: &Value) -> Result<Option<Value>, EbbError> {
    todo!()
}

/// TS: `enrichmentRelease(purl: unknown, version: unknown, cpes: readonly unknown[]): SbomRelease | undefined`
pub fn enrichment_release(
    _purl: &Value,
    _version: &Value,
    _cpes: &[Value],
) -> Result<Option<Value>, EbbError> {
    todo!()
}

/// TS: `evidenceFor(component: JsonRecord, identity: SbomRelease | undefined, summary: SbomSummary, ebb: SbomLifecycle | undefined): { evidence: Evidence[]; unmaintained: UnmaintainedEvidence[] }`
pub fn evidence_for(
    _component: &Value,
    _identity: Option<&Value>,
    _summary: &Value,
    _ebb: Option<&Value>,
) -> Result<Value, EbbError> {
    todo!()
}

/// TS: `isSupportDeadline(evidence: Evidence): boolean`
pub fn is_support_deadline(_evidence: &Value) -> Result<bool, EbbError> {
    todo!()
}
