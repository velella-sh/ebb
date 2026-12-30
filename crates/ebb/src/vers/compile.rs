//! Ported from `src/vers/compile.ts`.
//!
//! shortcut: TypeScript caches the parsed range on the rule object; this parses on each call. Cache it in the
//! check engine (package E3) if profiles show it.

use super::{VersRange, parse_vers_lenient};
use crate::errors::EbbError;
use crate::types::registry::RegistryRule;

pub fn get_compiled_vers(rule: &RegistryRule) -> Result<VersRange, EbbError> {
    parse_vers_lenient(&rule.vers)
}

pub fn compile_rule_vers(rule: &RegistryRule) -> Result<VersRange, EbbError> {
    get_compiled_vers(rule)
}

pub fn compile_rules_vers(rules: &[RegistryRule]) -> Result<(), EbbError> {
    for rule in rules {
        compile_rule_vers(rule)?;
    }
    Ok(())
}
