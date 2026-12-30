//! Stub for `src/product-name.ts`.
//!
//! Types to port: ProductRecord.

use crate::errors::EbbError;
use serde_json::Value;

/// TS: `normalizeProductKey(value: string): string`
pub fn normalize_product_key(_value: &str) -> Result<String, EbbError> {
    todo!()
}

/// TS: `productNameQuery(name: string): string`
pub fn product_name_query(_name: &str) -> Result<String, EbbError> {
    todo!()
}

/// TS: `productsFromRules(rules: readonly RegistryV2Rule[]): ProductRecord[]`
pub fn products_from_rules(
    _rules: &[crate::types::registry::RegistryRule],
) -> Result<Vec<Value>, EbbError> {
    todo!()
}

/// TS: `productVersionScopeCount(product: ProductRecord): number`
pub fn product_version_scope_count(_product: &Value) -> Result<f64, EbbError> {
    todo!()
}

/// TS: `rankProductsForName(name: string, products: readonly ProductRecord[]): ProductRecord[]`
pub fn rank_products_for_name(_name: &str, _products: &[Value]) -> Result<Vec<Value>, EbbError> {
    todo!()
}
