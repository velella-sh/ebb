//! Stub for `src/rule-versions.ts`.
//!
//! Types to port: ReleaseLineBounds.

use crate::errors::EbbError;
use serde_json::Value;

/// TS: `releaseLineFromVers(vers: string, publisherReleaseBounds = false): ReleaseLineBounds | undefined`
pub fn release_line_from_vers(
    _vers: &str,
    _publisher_release_bounds: Option<&Value>,
) -> Result<Option<Value>, EbbError> {
    todo!()
}

/// TS: `kubernetesRuleVersion(version: string): string | undefined`
pub fn kubernetes_rule_version(_version: &str) -> Result<Option<String>, EbbError> {
    todo!()
}

/// TS: `jdkRuleVersion(major: number): string`
pub fn jdk_rule_version(_major: f64) -> Result<String, EbbError> {
    todo!()
}

/// TS: `ruleCoversLineRange(ruleVers: string, lineVers: string): boolean`
pub fn rule_covers_line_range(_rule_vers: &str, _line_vers: &str) -> Result<bool, EbbError> {
    todo!()
}
