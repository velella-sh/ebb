//! Stub for `src/index-build.ts`.
//!
//! Types to port: PurlRuleMap, PurlProductMap.

use crate::errors::EbbError;
use serde_json::Value;

/// TS: `buildPurlIndex(rules: readonly RegistryV2Rule[]): PurlRuleMap`
pub fn build_purl_index(
    _rules: &[crate::types::registry::RegistryRule],
) -> Result<Value, EbbError> {
    todo!()
}

/// TS: `buildProductPurlIndex(products: readonly ProductRecord[]): PurlProductMap`
pub fn build_product_purl_index(_products: &[Value]) -> Result<Value, EbbError> {
    todo!()
}

/// TS: `lookupByPurl(index: ReadonlyMap<string, T>, purlOrName: string): T | undefined`
pub fn lookup_by_purl(_index: &Value, _purl_or_name: &str) -> Result<Option<Value>, EbbError> {
    todo!()
}
