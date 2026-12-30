//! Ported from `src/index-build.ts`: PURL identity indexes for rule and product lookups.

use indexmap::IndexMap;

use crate::errors::EbbError;
use crate::product_name::ProductRecord;
use crate::purl::{identity_of, normalize_purl, parse_purl, purl_identity};
use crate::types::registry::RegistryRule;

pub type PurlRuleMap<'a> = IndexMap<String, Vec<&'a RegistryRule>>;
pub type PurlProductMap<'a> = IndexMap<String, &'a ProductRecord>;

pub fn build_purl_index(rules: &[RegistryRule]) -> Result<PurlRuleMap<'_>, EbbError> {
    let mut map = PurlRuleMap::new();
    for rule in rules {
        map.entry(purl_identity(&rule.purl)?)
            .or_default()
            .push(rule);
    }
    Ok(map)
}

pub fn build_product_purl_index(
    products: &[ProductRecord],
) -> Result<PurlProductMap<'_>, EbbError> {
    products
        .iter()
        .map(|product| Ok((purl_identity(&product.purl)?, product)))
        .collect()
}

/// The identity a user-typed PURL names; `githubactions` is the `github` type the bundled rules use.
pub(crate) fn typed_identity(purl: &str) -> Result<String, EbbError> {
    let mut parsed = parse_purl(&normalize_purl(purl)?)?;
    if parsed.kind == "githubactions" {
        parsed.kind = "github".to_owned();
    }
    identity_of(&parsed)
}

pub fn lookup_by_purl<'a, T>(index: &'a IndexMap<String, T>, purl_or_name: &str) -> Option<&'a T> {
    index.get(&typed_identity(purl_or_name).ok()?)
}
