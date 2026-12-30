//! Stub for `src/packed/verdict-rules.ts`.
//!
//! Data to port: verdictReaders, ruleEvidence.

use crate::errors::EbbError;

/// TS: `fullRule(rule: RegistryV2Rule): RegistryV2Rule`
pub fn full_rule(
    _rule: &crate::types::registry::RegistryRule,
) -> Result<crate::types::registry::RegistryRule, EbbError> {
    todo!()
}
