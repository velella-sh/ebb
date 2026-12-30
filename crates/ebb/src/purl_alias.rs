//! Stub for `src/purl-alias.ts`.

use crate::errors::EbbError;

/// TS: `registeredRuleAlias(identity: string): string | undefined`
pub fn registered_rule_alias(_identity: &str) -> Result<Option<String>, EbbError> {
    todo!()
}

/// TS: `genericRuleAlias(identity: string): string | undefined`
pub fn generic_rule_alias(_identity: &str) -> Result<Option<String>, EbbError> {
    todo!()
}

/// TS: `sameRuleIdentity(left: string, right: string): boolean`
pub fn same_rule_identity(_left: &str, _right: &str) -> Result<bool, EbbError> {
    todo!()
}
