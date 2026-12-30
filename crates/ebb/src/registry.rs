//! Stub for `src/registry.ts`.
//!
//! Types to port: LifecycleEvent, ProvenanceMethod, Provenance, RegistryV2Rule, RegistryV2, StaleRule.
//!
//! Data to port: REGISTRY_V2_SCHEMA_VERSION, DEFAULT_MAX_REVIEW_AGE_DAYS, lifecycleEvents, lifecycleEventPrecedence, provenanceMethods, SCHEMES_BY_PURL_TYPE.

use crate::errors::EbbError;
use serde_json::Value;

/// TS: `isCalendarSequence(value: unknown): value is number`
pub fn is_calendar_sequence(_value: &Value) -> bool {
    todo!()
}

/// TS: `isSourceUsageRule(rule: RegistryV2Rule): boolean`
pub fn is_source_usage_rule(
    _rule: &crate::types::registry::RegistryRule,
) -> Result<bool, EbbError> {
    todo!()
}

/// TS: `isComponentRule(rule: RegistryV2Rule): boolean`
pub fn is_component_rule(_rule: &crate::types::registry::RegistryRule) -> Result<bool, EbbError> {
    todo!()
}

/// TS: `isBrowserSymbolRule(rule: RegistryV2Rule): boolean`
pub fn is_browser_symbol_rule(
    _rule: &crate::types::registry::RegistryRule,
) -> Result<bool, EbbError> {
    todo!()
}

/// TS: `isIsoDate(value: unknown): value is string`
pub fn is_iso_date(_value: &Value) -> bool {
    todo!()
}

/// TS: `deadlineForVersion(rule: RegistryV2Rule, version: string): string | undefined`
pub fn deadline_for_version(
    _rule: &crate::types::registry::RegistryRule,
    _version: &str,
) -> Result<Option<String>, EbbError> {
    todo!()
}

/// TS: `registryV2Issues(value: unknown): string[]`
pub fn registry_v2_issues(_value: &Value) -> Result<Vec<String>, EbbError> {
    todo!()
}

/// TS: `clearRegistryCache(): void`
pub fn clear_registry_cache() -> Result<(), EbbError> {
    todo!()
}

/// TS: `validateRegistryV2(value: unknown): RegistryV2`
pub fn validate_registry_v2(_value: &Value) -> Result<crate::types::registry::Registry, EbbError> {
    todo!()
}

/// TS: `staleRules(registry: RegistryV2, now: Date): StaleRule[]`
pub fn stale_rules(
    _registry: &crate::types::registry::Registry,
    _now: std::time::SystemTime,
) -> Result<Vec<Value>, EbbError> {
    todo!()
}

/// TS: `legacyRule(rule: RegistryV2Rule): Record<string, unknown>`
pub fn legacy_rule(_rule: &crate::types::registry::RegistryRule) -> Result<Value, EbbError> {
    todo!()
}

/// TS: `loadRegistryRules(value: unknown, definition: RegistryDefinition<Rule>): Registry<Rule>`
pub fn load_registry_rules(_value: &Value, _definition: &Value) -> Result<Value, EbbError> {
    todo!()
}

/// TS: `withoutSymbolRules(data: unknown): unknown`
pub fn without_symbol_rules(_data: &Value) -> Result<Value, EbbError> {
    todo!()
}
