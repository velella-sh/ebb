//! Stub for `src/replacement-core.ts`.
//!
//! Types to port: NoSuccessor, ReplacementDetails.

use crate::errors::EbbError;
use serde_json::Value;

/// TS: `formatReplacement(purlOrName: string, ruleId: string, rawReplacement: string): string | null`
pub fn format_replacement(
    _purl_or_name: &str,
    _rule_id: &str,
    _raw_replacement: &str,
) -> Result<Option<String>, EbbError> {
    todo!()
}

/// TS: `replacementFor(purl: string, version: string, options?: { details: true }): string | null | ReplacementDetails`
pub fn replacement_for(
    _purl: &str,
    _version: &str,
    _options: Option<&Value>,
) -> Result<Value, EbbError> {
    todo!()
}

/// TS: `replacementsFor(purl: string, version: string): RelocatedReplacement[]`
pub fn replacements_for(
    _purl: &str,
    _version: &str,
) -> Result<Vec<crate::types::domain::RelocatedReplacement>, EbbError> {
    todo!()
}
