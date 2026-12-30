//! Ported from `src/lookup.ts`: rule lookup by PURL or product name.

use std::sync::{Arc, Mutex};

use serde::Serialize;
use serde_json::{Map, Value};

use crate::data::load::BUNDLED_ECOSYSTEMS;
use crate::data_source::load_data_file;
use crate::errors::{EbbError, EbbErrorCode};
use crate::index_build::typed_identity;
use crate::product_name::{
    ProductRecord, normalize_product_key, product_name_query, products_from_rules,
    rank_products_for_name,
};
use crate::purl::{locale_compare, purl_identity};
use crate::purl_alias::generic_rule_alias;
use crate::registry::{
    LIFECYCLE_EVENT_PRECEDENCE, deadline_for_version, is_component_rule, is_source_usage_rule,
    validate_registry_v2,
};
use crate::release_history::release_history_for;
use crate::types::domain::{EvidenceSource, Severity};
use crate::types::registry::{LifecycleEvent, RegistryRule};
use crate::vers::compile::{compile_rules_vers, get_compiled_vers};
use crate::vers::vers_contains;

pub const LOOKUP_SCHEMA_VERSION: &str = "ebb.lookup.v1";

/// TypeScript's `LookupError`.
pub fn lookup_error(message: impl Into<String>) -> EbbError {
    EbbError::plain(EbbErrorCode::Internal, message)
}

#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LookupFinding {
    pub rule_id: String,
    pub ecosystem: String,
    pub event: LifecycleEvent,
    pub severity: Severity,
    pub title: String,
    pub summary: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub deadline: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub release_date: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub lts: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub replacement: Option<String>,
    pub affected_versions: String,
    pub sources: Vec<EvidenceSource>,
}

#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct LookupQuery {
    pub name: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub version: Option<String>,
}

#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct LookupProduct {
    pub id: String,
    pub purl: String,
    pub name: String,
    pub ecosystems: Vec<String>,
}

#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LookupResult {
    pub schema_version: &'static str,
    pub query: LookupQuery,
    pub product: LookupProduct,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub version: Option<String>,
    /// A lifecycle event, or `supported`.
    pub status: &'static str,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub deadline: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub replacement: Option<String>,
    pub findings: Vec<LookupFinding>,
    /// `history`, `versionCommand` and `versionCommandSource`.
    #[serde(flatten)]
    pub release_history: Map<String, Value>,
}

/// The products of the active rules. TypeScript builds them once per process.
fn products() -> Result<Arc<Vec<ProductRecord>>, EbbError> {
    static PRODUCTS: Mutex<Option<Arc<Vec<ProductRecord>>>> = Mutex::new(None);
    let mut loaded = PRODUCTS
        .lock()
        .unwrap_or_else(std::sync::PoisonError::into_inner);
    if let Some(products) = &*loaded {
        return Ok(products.clone());
    }
    let mut rules: Vec<RegistryRule> = Vec::new();
    for ecosystem in BUNDLED_ECOSYSTEMS {
        let document = load_data_file(&format!("registry/{ecosystem}.json"))?;
        let parsed = validate_registry_v2(&document)?.rules;
        compile_rules_vers(&parsed)?;
        rules.extend(parsed);
    }
    // A rule that describes source usage says nothing about the package, so it names no product.
    rules.retain(|rule| !is_source_usage_rule(rule));
    let products = Arc::new(products_from_rules(&rules)?);
    *loaded = Some(products.clone());
    Ok(products)
}

/// Levenshtein distance over UTF-16 units.
fn edit_distance(left: &str, right: &str) -> usize {
    let right: Vec<u16> = right.encode_utf16().collect();
    let mut previous: Vec<usize> = (0..=right.len()).collect();
    for (row, a) in left.encode_utf16().enumerate() {
        let mut current = vec![row + 1];
        for (column, b) in right.iter().enumerate() {
            current.push(
                (previous[column + 1] + 1)
                    .min(current[column] + 1)
                    .min(previous[column] + usize::from(a != *b)),
            );
        }
        previous = current;
    }
    previous[right.len()]
}

fn nearest_products<'a>(query: &str, products: &'a [ProductRecord]) -> Vec<&'a ProductRecord> {
    let mut ranked: Vec<(usize, &ProductRecord)> = products
        .iter()
        .map(|product| {
            let distance = product
                .aliases
                .iter()
                .map(|alias| edit_distance(query, alias))
                .min()
                .unwrap_or(usize::MAX);
            (distance, product)
        })
        .collect();
    ranked.sort_by(|(a, left), (b, right)| {
        a.cmp(b).then_with(|| locale_compare(&left.id, &right.id))
    });
    ranked.into_iter().map(|(_, product)| product).collect()
}

/// A package URL names one product exactly.
fn resolve_purl<'a>(
    name: &str,
    products: &'a [ProductRecord],
) -> Result<&'a ProductRecord, EbbError> {
    let identity = typed_identity(name)
        .map_err(|_| lookup_error(format!("Invalid package URL \"{name}\".")))?;
    let mut by_identity = indexmap::IndexMap::new();
    for product in products {
        by_identity.insert(purl_identity(&product.purl)?, product);
    }
    by_identity
        .get(&identity)
        .or_else(|| generic_rule_alias(&identity).and_then(|alias| by_identity.get(alias)))
        .copied()
        .ok_or_else(|| {
            lookup_error(format!(
                "Unknown product \"{name}\". Ebb has no lifecycle rules for this package URL."
            ))
        })
}

fn resolve_product<'a>(
    name: &str,
    products: &'a [ProductRecord],
) -> Result<&'a ProductRecord, EbbError> {
    if name.to_lowercase().starts_with("pkg:") {
        return resolve_purl(name, products);
    }
    if let Some(first) = rank_products_for_name(name, products).into_iter().next() {
        return Ok(first);
    }
    let mut query = product_name_query(name);
    if query.is_empty() {
        query = normalize_product_key(name);
    }
    let mut suggestions: Vec<String> = Vec::new();
    for product in nearest_products(&query, products).into_iter().take(3) {
        let quoted = format!("\"{}\"", product.name);
        if !suggestions.contains(&quoted) {
            suggestions.push(quoted);
        }
    }
    Err(lookup_error(format!(
        "Unknown product \"{name}\". Did you mean {}?",
        suggestions.join(", ")
    )))
}

fn matches_version(rule: &RegistryRule, version: &str) -> Result<bool, EbbError> {
    let range = get_compiled_vers(rule)?;
    let mut candidates = vec![version.to_owned()];
    if !version.is_empty() && version.bytes().all(|b| b.is_ascii_digit()) {
        candidates.push(format!("{version}.0.0"));
    }
    Ok(candidates
        .iter()
        .any(|candidate| vers_contains(&range, candidate).unwrap_or(false)))
}

fn to_finding(rule: &RegistryRule, version: Option<&str>) -> LookupFinding {
    let deadline = match version {
        None => rule.deadline.clone(),
        Some(version) => deadline_for_version(rule, version),
    };
    LookupFinding {
        rule_id: rule.id.clone(),
        ecosystem: rule.ecosystem.clone(),
        event: rule.event,
        severity: rule.severity,
        title: rule.title.clone(),
        summary: rule.summary.clone(),
        deadline,
        release_date: rule.release_date.clone(),
        lts: rule.lts.filter(|lts| *lts),
        replacement: rule.replacement.clone(),
        affected_versions: rule.vers.clone(),
        sources: rule.sources.clone(),
    }
}

/// Resolves a product name, and optionally a version, against the rules. No network.
pub fn lookup_product(name: &str, version: Option<&str>) -> Result<LookupResult, EbbError> {
    let products = products()?;
    let product = resolve_product(name, &products)?;
    let mut findings = Vec::new();
    for rule in product.rules.iter().filter(|rule| is_component_rule(rule)) {
        if match version {
            None => true,
            Some(version) => matches_version(rule, version)?,
        } {
            findings.push(to_finding(rule, version));
        }
    }
    findings.sort_by(|left, right| {
        let undated = |f: &LookupFinding| f.deadline.is_none();
        undated(left)
            .cmp(&undated(right))
            .then_with(|| {
                locale_compare(
                    left.deadline.as_deref().unwrap_or_default(),
                    right.deadline.as_deref().unwrap_or_default(),
                )
            })
            .then_with(|| locale_compare(&left.rule_id, &right.rule_id))
    });
    let primary = LIFECYCLE_EVENT_PRECEDENCE
        .iter()
        .find_map(|event| findings.iter().find(|finding| finding.event == *event));
    let deadline = findings
        .iter()
        .filter(|finding| {
            finding.event != LifecycleEvent::EndOfActiveSupport
                || primary.is_some_and(|p| p.event == finding.event)
        })
        .filter_map(|finding| finding.deadline.clone())
        .min();
    let status = primary.map_or("supported", |finding| finding.event.as_str());
    let replacement = primary.and_then(|finding| finding.replacement.clone());
    Ok(LookupResult {
        schema_version: LOOKUP_SCHEMA_VERSION,
        query: LookupQuery {
            name: name.to_owned(),
            version: version.map(str::to_owned),
        },
        product: LookupProduct {
            id: product.id.clone(),
            purl: product.purl.clone(),
            name: product.name.clone(),
            ecosystems: product.ecosystems.clone(),
        },
        version: version.map(str::to_owned),
        status,
        deadline,
        replacement,
        findings,
        release_history: release_history_for(Some(&purl_identity(&product.purl)?), None),
    })
}

/// Plain text: the verdict first, then each rule with its evidence links.
pub fn render_lookup_text(result: &LookupResult) -> String {
    let version = result
        .version
        .as_ref()
        .map_or_else(String::new, |v| format!(" {v}"));
    let mut lines = vec![format!(
        "{}{version} — {}",
        result.product.name, result.status
    )];
    if let Some(deadline) = &result.deadline {
        lines.push(format!("Ended: {deadline}"));
    }
    if let Some(replacement) = &result.replacement {
        lines.push(format!("Replacement: {replacement}"));
    }
    if result.findings.is_empty() {
        lines.push("No lifecycle rule matches this version.".to_owned());
    }
    for finding in &result.findings {
        let deadline = finding
            .deadline
            .as_ref()
            .map_or_else(String::new, |d| format!(" {d}"));
        lines.push(format!(
            "- {}{deadline}: {} ({})",
            finding.event, finding.title, finding.severity
        ));
        for source in &finding.sources {
            lines.push(format!("  {}: {}", source.title, source.url));
        }
    }
    lines.push(format!("Product: {}", result.product.purl));
    lines.join("\n")
}
