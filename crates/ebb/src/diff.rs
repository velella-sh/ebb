//! Stub for `src/diff.ts`.
//!
//! Types to port: DiffError (an error: use EbbError or a local type), RuleFieldChange, ChangedRuleDiff, RenamedRuleDiff, DataDiffSummary, DataDiffResult, DiffTarget, DiffOptions.
//!
//! Data to port: DATA_DIFF_SCHEMA_VERSION.

use crate::errors::EbbError;
use serde_json::Value;

/// TS: `diffRules(fromRules: Iterable<RegistryV2Rule>, toRules: Iterable<RegistryV2Rule>, options: { fromLabel?: string | undefined; toLabel?: string | undefined; ecosystem?: string | readonly string[] | undefined; } = {}): DataDiffResult`
pub fn diff_rules(
    _from_rules: &[crate::types::registry::RegistryRule],
    _to_rules: &[crate::types::registry::RegistryRule],
    _options: Option<&Value>,
) -> Result<Value, EbbError> {
    todo!()
}

/// TS: `diff(from?: DiffTarget, to?: DiffTarget, options: DiffOptions = {}): Promise<DataDiffResult>`
pub fn diff(
    _from: Option<&Value>,
    _to: Option<&Value>,
    _options: Option<&Value>,
) -> Result<Value, EbbError> {
    todo!()
}

/// TS: `formatDiffMarkdown(result: DataDiffResult): string`
pub fn format_diff_markdown(_result: &Value) -> Result<String, EbbError> {
    todo!()
}

/// TS: `formatDiffText(result: DataDiffResult, options: { color?: boolean } = {}): string`
pub fn format_diff_text(_result: &Value, _options: Option<&Value>) -> Result<String, EbbError> {
    todo!()
}
