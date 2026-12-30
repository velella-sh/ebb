//! Stub for `src/site-routes.ts`.
//!
//! Types to port: PackedRoutes.
//!
//! Data to port: routeIdsDigest.

use crate::errors::EbbError;
use serde_json::Value;

/// TS: `deriveRuleSlug(ruleId: string): string`
pub fn derive_rule_slug(_rule_id: &str) -> Result<String, EbbError> {
    todo!()
}

/// TS: `bundledRouteIds(directory: string): string[]`
pub fn bundled_route_ids(_directory: &str) -> Result<Vec<String>, EbbError> {
    todo!()
}

/// TS: `unpackRuleRoutes(packed: PackedRoutes, baseline: readonly string[]): Map<string, string>`
pub fn unpack_rule_routes(_packed: &Value, _baseline: &[String]) -> Result<Value, EbbError> {
    todo!()
}

/// TS: `canonicalRuleUrl(ruleId: string): string | undefined`
pub fn canonical_rule_url(_rule_id: &str) -> Result<Option<String>, EbbError> {
    todo!()
}
