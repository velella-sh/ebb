//! Stub for `src/confidence.ts`.
//!
//! Types to port: RuleConfidence.

use crate::errors::EbbError;
use serde_json::Value;

/// TS: `isOfficialSource(source: EvidenceSource | { url: string } | string): boolean`
pub fn is_official_source(_source: &Value) -> Result<bool, EbbError> {
    todo!()
}

/// TS: `gateConfidence(rule: ConfidenceInput): RuleConfidence | undefined`
pub fn gate_confidence(
    _rule: &Value,
) -> Result<Option<crate::types::registry::RuleConfidence>, EbbError> {
    todo!()
}

/// TS: `confidenceOf(rule: Partial<RegistryV2Rule> | Record<string, unknown>): RuleConfidence`
pub fn confidence_of(_rule: &Value) -> Result<crate::types::registry::RuleConfidence, EbbError> {
    todo!()
}
