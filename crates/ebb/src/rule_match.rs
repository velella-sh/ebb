//! Stub for `src/rule-match.ts`.

use crate::errors::EbbError;
use serde_json::Value;

/// TS: `normalizeVersionInput(version: string): string`
pub fn normalize_version_input(_version: &str) -> Result<String, EbbError> {
    todo!()
}

/// TS: `ruleVersionText(scheme: string, version: string, normalizedVersion: string): string`
pub fn rule_version_text(
    _scheme: &str,
    _version: &str,
    _normalized_version: &str,
) -> Result<String, EbbError> {
    todo!()
}

/// TS: `ruleMatchesVersion(rule: RegistryV2Rule, version: string, normalizedVersion: string): boolean`
pub fn rule_matches_version(
    _rule: &crate::types::registry::RegistryRule,
    _version: &str,
    _normalized_version: &str,
) -> Result<bool, EbbError> {
    todo!()
}

/// TS: `rangeCells(declared: VersRange, bounds: readonly VersRange[])`
pub fn range_cells(_declared: &Value, _bounds: &[Value]) -> Result<Value, EbbError> {
    todo!()
}

/// TS: `ruleCovers(rule: Pick<RegistryV2Rule, "purl" | "vers">, version: string): boolean`
pub fn rule_covers(_rule: &Value, _version: &str) -> Result<bool, EbbError> {
    todo!()
}

/// TS: `ruleCoversRange(rule: Pick<RegistryV2Rule, "vers">, range: string): RangeStatus`
pub fn rule_covers_range(_rule: &Value, _range: &str) -> Result<Value, EbbError> {
    todo!()
}
