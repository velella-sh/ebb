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

/// What a product is grouped by: all a lookup by name reads of a rule.
pub trait ProductRule {
    fn purl(&self) -> &str;
    fn ecosystem(&self) -> &str;
    fn vers(&self) -> &str;
}

impl ProductRule for RegistryRule {
    fn purl(&self) -> &str {
        &self.purl
    }
    fn ecosystem(&self) -> &str {
        &self.ecosystem
    }
    fn vers(&self) -> &str {
        &self.vers
    }
}

#[derive(Clone, Debug)]
pub struct ProductRecord<R = RegistryRule> {
    pub id: String,
    pub purl: String,
    pub name: String,
    pub ecosystems: Vec<String>,
    pub aliases: IndexSet<String>,
    /// Name of the legacy identity this product replaced, so a bare name keeps ranking as an exact name.
    pub legacy_name: Option<String>,
    pub rules: Vec<R>,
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
    group_products(rules.iter().cloned())
}

pub(crate) fn group_products<R: ProductRule>(
    rules: impl IntoIterator<Item = R>,
) -> Result<Vec<ProductRecord<R>>, EbbError> {
    let mut products: IndexMap<String, ProductRecord<R>> = IndexMap::new();
    for rule in rules {
        let purl = rule.purl();
        if !products.contains_key(purl) {
            let parsed = parse_purl(purl)?;
            let id = product_id(purl)?;
            // A canonical key keeps answering to the name of the generic identity it replaced.
            let mut legacy_name = None;
            let mut names = vec![id.clone(), parsed.name.clone()];
            if let Some(namespace) = &parsed.namespace {
                names.extend(namespace.split('/').map(str::to_owned));
            }
            if let Some(alias) = registered_rule_alias(purl) {
                if alias.starts_with("pkg:generic/") && !purl.starts_with("pkg:generic/") {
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
                purl.to_owned(),
                ProductRecord {
                    id,
                    purl: purl.to_owned(),
                    name: parsed.name,
                    ecosystems: Vec::new(),
                    aliases,
                    legacy_name,
                    rules: Vec::new(),
                },
            );
        }
        let product = &mut products[purl];
        if !product.ecosystems.iter().any(|e| e == rule.ecosystem()) {
            product.ecosystems.push(rule.ecosystem().to_owned());
        }
        product.rules.push(rule);
    }
    let mut records: Vec<ProductRecord<R>> = products.into_values().collect();
    for product in &mut records {
        product.ecosystems.sort();
    }
    records.sort_by(|left, right| locale_compare(&left.purl, &right.purl));
    Ok(records)
}

/// Count the version scopes without giving extra weight to separate events on the same range.
pub fn product_version_scope_count<R: ProductRule>(product: &ProductRecord<R>) -> usize {
    product
        .rules
        .iter()
        .map(ProductRule::vers)
        .collect::<HashSet<_>>()
        .len()
}

/// Products matching a bare name: prefer an exact product name, then broader version coverage, then id.
pub fn rank_products_for_name<'a, R: ProductRule>(
    name: &str,
    products: &'a [ProductRecord<R>],
) -> Vec<&'a ProductRecord<R>> {
    let query = product_name_query(name);
    if query.is_empty() {
        return Vec::new();
    }
    let matches: Vec<&ProductRecord<R>> = products
        .iter()
        .filter(|product| product.aliases.contains(&query))
        .collect();
    if matches.len() <= 1 {
        return matches;
    }
    let named: Vec<&ProductRecord<R>> = matches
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
