//! Stub for `src/consequences.ts`.

use crate::errors::EbbError;
use serde_json::Value;

/// TS: `sortConsequenceMilestones(milestones: readonly ConsequenceMilestone[]): ConsequenceMilestone[]`
pub fn sort_consequence_milestones(
    _milestones: &[crate::types::domain::ConsequenceMilestone],
) -> Result<Vec<crate::types::domain::ConsequenceMilestone>, EbbError> {
    todo!()
}

/// TS: `summarizeConsequenceOperations(milestones: readonly ConsequenceMilestone[], asOf: string | undefined): ConsequenceOperationState[]`
pub fn summarize_consequence_operations(
    _milestones: &[crate::types::domain::ConsequenceMilestone],
    _as_of: Option<&str>,
) -> Result<Vec<crate::types::domain::ConsequenceOperationState>, EbbError> {
    todo!()
}

/// TS: `evaluateRuleConsequences(rule: { id: string; consequences?: readonly ConsequenceMilestoneDefinition[] }, asOf: string | undefined): MatchConsequences | undefined`
pub fn evaluate_rule_consequences(
    _rule: &Value,
    _as_of: Option<&str>,
) -> Result<Option<crate::types::domain::MatchConsequences>, EbbError> {
    todo!()
}

/// TS: `legacyConsequenceMilestones(ruleId: string, event: LifecycleEvent, deadline: string | null, datePrecision: "day" | "month" | undefined, sources: readonly EvidenceSource[], projected = false): MatchConsequences`
pub fn legacy_consequence_milestones(
    _rule_id: &str,
    _event: crate::types::registry::LifecycleEvent,
    _deadline: Option<&str>,
    _date_precision: Option<&str>,
    _sources: &[crate::types::domain::EvidenceSource],
    _projected: Option<&Value>,
) -> Result<crate::types::domain::MatchConsequences, EbbError> {
    todo!()
}

/// TS: `legacyCheckMilestone(ruleId: string, event: "deprecated" | "unsupported" | "end-of-life" | "removed" | "scheduled", date: string | null, datePrecision: "day" | "month" | undefined, sources: readonly EvidenceSource[]): ConsequenceMilestone | undefined`
pub fn legacy_check_milestone(
    _rule_id: &str,
    _event: &str,
    _date: Option<&str>,
    _date_precision: Option<&str>,
    _sources: &[crate::types::domain::EvidenceSource],
) -> Result<Option<crate::types::domain::ConsequenceMilestone>, EbbError> {
    todo!()
}
