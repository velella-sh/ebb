//! Ported from `src/purl-alias.ts`.

use crate::purl_alias_data::CANONICAL_ALIASES;

/// The other identity in a reviewed canonical/legacy pair.
pub fn registered_rule_alias(identity: &str) -> Option<&'static str> {
    if !identity.starts_with("pkg:github/") && !identity.starts_with("pkg:generic/") {
        return None;
    }
    // Reverse pairs come last in TypeScript's map, so they win.
    CANONICAL_ALIASES
        .iter()
        .find(|(_, legacy)| *legacy == identity)
        .map(|(canonical, _)| *canonical)
        .or_else(|| {
            CANONICAL_ALIASES
                .iter()
                .find(|(canonical, _)| *canonical == identity)
                .map(|(_, legacy)| *legacy)
        })
}

/// A legacy generic identity to its stored canonical or renamed identity, never the reverse.
pub fn generic_rule_alias(identity: &str) -> Option<&'static str> {
    identity
        .starts_with("pkg:generic/")
        .then(|| registered_rule_alias(identity))
        .flatten()
}

/// True when both identities are equal or form one reviewed canonical/legacy pair.
pub fn same_rule_identity(left: &str, right: &str) -> bool {
    left == right || registered_rule_alias(left) == Some(right)
}
