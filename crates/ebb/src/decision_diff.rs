//! Stub for `src/decision-diff.ts`.
//!
//! Types to port: DecisionDiffSnapshot, DecisionDiffDocument, DecisionDiffOptions, DecisionDiffSnapshotIdentity, DecisionDiffEvaluation, DecisionDiffEffect, DecisionDiffReason, DecisionDiffRuleChanges, DecisionDiffResult.

use crate::errors::EbbError;
use serde_json::Value;

/// TS: `decisionDiff(options: DecisionDiffOptions): DecisionDiffResult`
pub fn decision_diff(_options: &Value) -> Result<Value, EbbError> {
    todo!()
}

/// TS: `formatDecisionDiffText(result: DecisionDiffResult): string`
pub fn format_decision_diff_text(_result: &Value) -> Result<String, EbbError> {
    todo!()
}
