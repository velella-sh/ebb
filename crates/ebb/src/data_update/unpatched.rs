//! Stub for `src/data-update/unpatched.ts`.

use crate::errors::EbbError;
use serde_json::Value;

/// TS: `unpatchedAfterEol(rule: RegistryV2Rule, asOf?: string): ResultMatch["unpatchedAfterEol"]`
pub fn unpatched_after_eol(
    _rule: &crate::types::registry::RegistryRule,
    _as_of: Option<&str>,
) -> Result<Value, EbbError> {
    todo!()
}
