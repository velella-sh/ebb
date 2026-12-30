//! Ported from `src/check.ts`: the public names of the check engine.

pub use crate::check_core::{
    CheckOptions, check, check_range, normalize_version_input, resolve_candidate_rules,
};
pub use crate::rule_match::{rule_covers, rule_covers_range, rule_matches_version};
