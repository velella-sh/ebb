//! Stub for `src/rule-lint.ts`.
//!
//! Types to port: RuleLintIssue, RuleLintResult.

use crate::errors::EbbError;
use serde_json::Value;

/// TS: `isRegistryFile(name: string): boolean`
pub fn is_registry_file(_name: &str) -> Result<bool, EbbError> {
    todo!()
}

/// TS: `defaultRuleFiles(root = process.cwd()): Promise<string[]>`
pub fn default_rule_files(_root: Option<&Value>) -> Result<Vec<String>, EbbError> {
    todo!()
}

/// TS: `lintRuleFiles(files: readonly string[]): Promise<RuleLintResult>`
pub fn lint_rule_files(_files: &[String]) -> Result<Value, EbbError> {
    todo!()
}

/// TS: `renderRuleLintText(result: RuleLintResult): string`
pub fn render_rule_lint_text(_result: &Value) -> Result<String, EbbError> {
    todo!()
}
