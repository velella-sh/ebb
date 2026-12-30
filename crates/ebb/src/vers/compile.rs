//! Stub for `src/vers/compile.ts`.
//!
//! Types to port: RuleWithCompiledVers.
//!
//! Data to port: COMPILED_VERS_RANGE.

use crate::errors::EbbError;
use serde_json::Value;

/// TS: `getCompiledVers(rule: RegistryV2Rule): VersRange`
pub fn get_compiled_vers(_rule: &crate::types::registry::RegistryRule) -> Result<Value, EbbError> {
    todo!()
}

/// TS: `compileRuleVers(rule: RegistryV2Rule): VersRange`
pub fn compile_rule_vers(_rule: &crate::types::registry::RegistryRule) -> Result<Value, EbbError> {
    todo!()
}

/// TS: `compileRulesVers(rules: readonly RegistryV2Rule[]): void`
pub fn compile_rules_vers(_rules: &[crate::types::registry::RegistryRule]) -> Result<(), EbbError> {
    todo!()
}
