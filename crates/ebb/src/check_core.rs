//! Stub for `src/check-core.ts`.
//!
//! Types to port: CheckError (an error: use EbbError or a local type), CheckStatus, CheckEvent, CheckMatch, CheckResult, VersionlessCheckResult, CheckOptions, RangeStatus, RangeMatch, RangeCheckResult.

use crate::errors::EbbError;
use serde_json::Value;

/// TS: `supportContextSnapshot(): { snapshot: SupportContextSnapshot; key: string }`
pub fn support_context_snapshot() -> Result<Value, EbbError> {
    todo!()
}

/// TS: `supportContextIdentity(purlOrName: string, cpe: ReturnType<typeof resolveCpe> | undefined): string | undefined`
pub fn support_context_identity(
    _purl_or_name: &str,
    _cpe: Option<&Value>,
) -> Result<Option<String>, EbbError> {
    todo!()
}

/// TS: `checkReferenceDay(options?: CheckOptions | string): string | undefined`
pub fn check_reference_day(_options: Option<&Value>) -> Result<Option<String>, EbbError> {
    todo!()
}

/// TS: `versionForCheck(purlOrName: string, version?: string): string | undefined`
pub fn version_for_check(
    _purl_or_name: &str,
    _version: Option<&str>,
) -> Result<Option<String>, EbbError> {
    todo!()
}

/// TS: `rulesIndex(): Map<string, RegistryV2Rule[]>`
pub fn rules_index() -> Result<Value, EbbError> {
    todo!()
}

/// TS: `resolveAllRulesForIdentity(identity: string): readonly RegistryV2Rule[]`
pub fn resolve_all_rules_for_identity(
    _identity: &str,
) -> Result<Vec<crate::types::registry::RegistryRule>, EbbError> {
    todo!()
}

/// TS: `resolveCandidateRules(purlOrName: string): readonly RegistryV2Rule[]`
pub fn resolve_candidate_rules(
    _purl_or_name: &str,
) -> Result<Vec<crate::types::registry::RegistryRule>, EbbError> {
    todo!()
}

/// TS: `checkCandidates(purlOrName: string): CheckCandidates`
pub fn check_candidates(_purl_or_name: &str) -> Result<Value, EbbError> {
    todo!()
}

/// TS: `beforeOldestFinishedLine(rules: readonly RegistryV2Rule[], version: string, normalizedVersion: string): boolean`
pub fn before_oldest_finished_line(
    _rules: &[crate::types::registry::RegistryRule],
    _version: &str,
    _normalized_version: &str,
) -> Result<bool, EbbError> {
    todo!()
}

/// TS: `resolveVersionForCheck(purlOrName: string, version: string): string`
pub fn resolve_version_for_check(_purl_or_name: &str, _version: &str) -> Result<String, EbbError> {
    todo!()
}

/// TS: `endOfLifeMonthFromRule(rule: RegistryV2Rule): string | undefined`
pub fn end_of_life_month_from_rule(
    _rule: &crate::types::registry::RegistryRule,
) -> Result<Option<String>, EbbError> {
    todo!()
}

/// TS: `statusFromMatches(matches: readonly CheckMatch[]): CheckStatus`
pub fn status_from_matches(
    _matches: &[crate::types::result::CheckMatch],
) -> Result<crate::types::result::ResultStatus, EbbError> {
    todo!()
}

/// TS: `orderMatches(matches: readonly CheckMatch[]): CheckMatch[]`
pub fn order_matches(
    _matches: &[crate::types::result::CheckMatch],
) -> Result<Vec<crate::types::result::CheckMatch>, EbbError> {
    todo!()
}

/// TS: `checkWithoutVersion(candidates: readonly RegistryV2Rule[], asOf: string | undefined, matchedVia?: "alias", evidence: readonly UnmaintainedEvidence[] = [], runtime?: RuntimeSupport): VersionlessCheckResult`
pub fn check_without_version(
    _candidates: &[crate::types::registry::RegistryRule],
    _as_of: Option<&str>,
    _matched_via: Option<&Value>,
    _evidence: Option<&[Value]>,
    _runtime: Option<&Value>,
) -> Result<Value, EbbError> {
    todo!()
}

/// TS: `check(purlOrName: string, versionInput?: string, options?: CheckOptions | string): CheckResult | VersionlessCheckResult`
pub fn check(
    _purl_or_name: &str,
    _version_input: Option<&str>,
    _options: Option<&Value>,
) -> Result<Value, EbbError> {
    todo!()
}

/// TS: `checkRange(purlOrName: string, range: string, options?: CheckOptions): RangeCheckResult`
pub fn check_range(
    _purl_or_name: &str,
    _range: &str,
    _options: Option<&Value>,
) -> Result<Value, EbbError> {
    todo!()
}
