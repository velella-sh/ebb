//! Ported from `src/product-name.ts`.

use crate::errors::EbbError;
use crate::purl::{locale_compare, parse_purl};
use crate::purl_alias::registered_rule_alias;
use crate::types::registry::RegistryRule;
use indexmap::{IndexMap, IndexSet};
use std::collections::HashSet;

/// Common names people type that differ from the package URL or product id.
const PRODUCT_ALIASES: [(&str, &str); 14] = [
    ("node", "nodejs"),
    ("node-js", "nodejs"),
    ("nodejs", "nodejs"),
    ("go", "golang"),
    ("golang", "golang"),
    ("py", "python"),
    ("python3", "python"),
    ("net", "dotnet"),
    ("dotnet", "dotnet"),
    ("k8s", "kubernetes"),
    ("postgres", "postgresql"),
    ("psql", "postgresql"),
    ("mongo", "mongodb"),
    ("ruby-on-rails", "rails"),
];

#[derive(Clone, Debug)]
pub struct ProductRecord {
    pub id: String,
    pub purl: String,
    pub name: String,
    pub ecosystems: Vec<String>,
    pub aliases: IndexSet<String>,
    /// Name of the legacy identity this product replaced, so a bare name keeps ranking as an exact name.
    pub legacy_name: Option<String>,
    pub rules: Vec<RegistryRule>,
}

/// Fold a human product name so `"Left Pad"` and `"left-pad"` match.
pub fn normalize_product_key(value: &str) -> String {
    value
        .to_lowercase()
        .split(|c: char| !(c.is_ascii_lowercase() || c.is_ascii_digit()))
        .filter(|part| !part.is_empty())
        .collect::<Vec<_>>()
        .join("-")
}

/// Apply the product aliases after normalizing.
pub fn product_name_query(name: &str) -> String {
    let normalized = normalize_product_key(name);
    match PRODUCT_ALIASES
        .iter()
        .find(|(alias, _)| *alias == normalized)
    {
        Some((_, product)) => (*product).to_owned(),
        None => normalized,
    }
}

fn product_id(purl: &str) -> Result<String, EbbError> {
    let parsed = parse_purl(purl)?;
    let mut parts = vec![parsed.kind.as_str()];
    if let Some(namespace) = &parsed.namespace {
        parts.extend(namespace.split('/'));
    }
    parts.push(&parsed.name);
    Ok(parts
        .join("-")
        .split(|c: char| !c.is_ascii_alphanumeric())
        .filter(|part| !part.is_empty())
        .collect::<Vec<_>>()
        .join("-")
        .to_lowercase())
}

/// Group rules into products keyed by purl, with aliases from id, name, and namespace segments.
pub fn products_from_rules(rules: &[RegistryRule]) -> Result<Vec<ProductRecord>, EbbError> {
    let mut products: IndexMap<&str, ProductRecord> = IndexMap::new();
    for rule in rules {
        if !products.contains_key(rule.purl.as_str()) {
            let parsed = parse_purl(&rule.purl)?;
            let id = product_id(&rule.purl)?;
            // A canonical key keeps answering to the name of the generic identity it replaced.
            let mut legacy_name = None;
            let mut names = vec![id.clone(), parsed.name.clone()];
            if let Some(namespace) = &parsed.namespace {
                names.extend(namespace.split('/').map(str::to_owned));
            }
            if let Some(alias) = registered_rule_alias(&rule.purl) {
                if alias.starts_with("pkg:generic/") && !rule.purl.starts_with("pkg:generic/") {
                    legacy_name = Some(parse_purl(alias)?.name);
                }
                names.push(product_id(alias)?);
                names.push(parse_purl(alias)?.name);
            }
            let aliases = names
                .iter()
                .map(|name| normalize_product_key(name))
                .filter(|name| !name.is_empty())
                .collect();
            products.insert(
                &rule.purl,
                ProductRecord {
                    id,
                    purl: rule.purl.clone(),
                    name: parsed.name,
                    ecosystems: Vec::new(),
                    aliases,
                    legacy_name,
                    rules: Vec::new(),
                },
            );
        }
        let product = &mut products[rule.purl.as_str()];
        product.rules.push(rule.clone());
        if !product.ecosystems.contains(&rule.ecosystem) {
            product.ecosystems.push(rule.ecosystem.clone());
        }
    }
    let mut records: Vec<ProductRecord> = products.into_values().collect();
    for product in &mut records {
        product.ecosystems.sort();
    }
    records.sort_by(|left, right| locale_compare(&left.purl, &right.purl));
    Ok(records)
}

/// Count the version scopes without giving extra weight to separate events on the same range.
pub fn product_version_scope_count(product: &ProductRecord) -> usize {
    product
        .rules
        .iter()
        .map(|rule| rule.vers.as_str())
        .collect::<HashSet<_>>()
        .len()
}

/// Products matching a bare name: prefer an exact product name, then broader version coverage, then id.
pub fn rank_products_for_name<'a>(
    name: &str,
    products: &'a [ProductRecord],
) -> Vec<&'a ProductRecord> {
    let query = product_name_query(name);
    if query.is_empty() {
        return Vec::new();
    }
    let matches: Vec<&ProductRecord> = products
        .iter()
        .filter(|product| product.aliases.contains(&query))
        .collect();
    if matches.len() <= 1 {
        return matches;
    }
    let named: Vec<&ProductRecord> = matches
        .iter()
        .copied()
        .filter(|product| {
            normalize_product_key(&product.name) == query
                || product
                    .legacy_name
                    .as_deref()
                    .is_some_and(|legacy| normalize_product_key(legacy) == query)
        })
        .collect();
    let mut candidates = if named.is_empty() { matches } else { named };
    candidates.sort_by(|left, right| {
        product_version_scope_count(right)
            .cmp(&product_version_scope_count(left))
            .then_with(|| locale_compare(&left.id, &right.id))
    });
    candidates
}
