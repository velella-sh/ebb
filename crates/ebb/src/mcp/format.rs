//! Stub for `src/mcp/format.ts`.
//!
//! Types to port: FormattedMatch, FormattedCheckResult.

use crate::errors::EbbError;
use serde_json::Value;

/// TS: `withLifecycleFields(result: T): T & { sourceUrls: string[]; matches: (FormattedMatch & { deadline: string | null })[] }`
pub fn with_lifecycle_fields(_result: &Value) -> Result<Value, EbbError> {
    todo!()
}

/// TS: `evidenceRule(ecosystem: string, id: string)`
pub fn evidence_rule(_ecosystem: &str, _id: &str) -> Result<Value, EbbError> {
    todo!()
}

/// TS: `ruleEvidence(rule?: RegistryV2Rule): RuleEvidence`
pub fn rule_evidence(
    _rule: Option<&crate::types::registry::RegistryRule>,
) -> Result<Value, EbbError> {
    todo!()
}

/// TS: `formatCheckResult(result: CheckResult): FormattedCheckResult`
pub fn format_check_result(_result: &crate::types::result::CheckResult) -> Result<Value, EbbError> {
    todo!()
}

/// TS: `formatCheckAllResult(result: CheckAllResult): { results: Array<FormattedCheckResult | (CheckAllEntry & { status: "error" })>; summary: CheckAllResult["summary"]; dataVersion?: string; provenance: { sources: string[]; reviewers: string[]; }; }`
pub fn format_check_all_result(
    _result: &crate::types::result::CheckAllResult,
) -> Result<Value, EbbError> {
    todo!()
}

/// TS: `toolError(error: unknown, remedy?: string): McpToolResult`
pub fn tool_error(_error: &Value, _remedy: Option<&str>) -> Result<Value, EbbError> {
    todo!()
}
