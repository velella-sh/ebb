//! Ported from `src/packed/verdict-rules.ts`.
//!
//! TypeScript maps a verdict-only rule object back to its full form. Rust loads whole rules, so there is nothing to
//! map: the packed index hydrates by position (`PackedIndex::full_rule`).

use crate::types::registry::RegistryRule;

pub fn full_rule(rule: &RegistryRule) -> &RegistryRule {
    rule
}
