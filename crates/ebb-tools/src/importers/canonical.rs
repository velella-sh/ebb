//! Ported from `tools/importers/canonical.ts`.

use crate::{Error, Result};
use serde_json::{Map, Value};
use velella_ebb::purl::{PackageUrl, format_purl, parse_purl, purl_identity};
use velella_ebb::purl_alias_data::CANONICAL_ALIASES;
use velella_ebb::validate::js::locale_compare;

const FIELD_ORDER: [&str; 14] = [
    "id",
    "ecosystem",
    "purl",
    "vers",
    "event",
    "title",
    "summary",
    "severity",
    "replacement",
    "deadline",
    "sources",
    "provenance",
    "migration",
    "usage",
];

/// A rule with its fields in registry order, so drafts and registry rules diff cleanly.
pub fn canonical_rule(rule: Map<String, Value>) -> Map<String, Value> {
    let rank = |key: &str| {
        FIELD_ORDER
            .iter()
            .position(|field| *field == key)
            .unwrap_or(FIELD_ORDER.len())
    };
    let mut entries: Vec<_> = rule.into_iter().collect();
    entries.sort_by(|(left, _), (right, _)| {
        rank(left)
            .cmp(&rank(right))
            .then_with(|| locale_compare(left, right))
    });
    entries.into_iter().collect()
}

/// Rewrites a legacy identity to its canonical PURL, keeping version, qualifiers and subpath.
pub fn rewrite_purl(purl: &str) -> Result<String> {
    let fail = |error: velella_ebb::errors::EbbError| Error(error.message);
    let identity = purl_identity(purl).map_err(fail)?;
    let target = CANONICAL_ALIASES
        .iter()
        .rev()
        .find(|(canonical, legacy)| *legacy == identity && !canonical.starts_with("pkg:generic/"));
    let Some((canonical, _)) = target else {
        return Ok(purl.to_owned());
    };
    let parsed = parse_purl(purl).map_err(fail)?;
    let target = parse_purl(canonical).map_err(fail)?;
    format_purl(&PackageUrl {
        kind: target.kind,
        namespace: target.namespace,
        name: target.name,
        version: target.version.or(parsed.version),
        qualifiers: target.qualifiers.or(parsed.qualifiers),
        subpath: target.subpath.or(parsed.subpath),
    })
    .map_err(fail)
}

fn rewrite_field(object: &mut Map<String, Value>) -> Result<()> {
    if let Some(Value::String(purl)) = object.get_mut("purl") {
        *purl = rewrite_purl(purl)?;
    }
    Ok(())
}

/// Names the component and its replacements by canonical identity.
pub fn canonical_identity_rule(mut rule: Map<String, Value>) -> Result<Map<String, Value>> {
    rewrite_field(&mut rule)?;
    if let Some(Value::Array(replacements)) = rule.get_mut("replacements") {
        for entry in replacements.iter_mut().filter_map(Value::as_object_mut) {
            rewrite_field(entry)?;
        }
    }
    Ok(rule)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn legacy_identities_become_canonical_and_keep_their_version() {
        assert_eq!(
            rewrite_purl("pkg:generic/bun@1.0").unwrap(),
            "pkg:github/oven-sh/bun@1.0"
        );
        assert_eq!(
            rewrite_purl("pkg:npm/left-pad").unwrap(),
            "pkg:npm/left-pad"
        );
    }
}
