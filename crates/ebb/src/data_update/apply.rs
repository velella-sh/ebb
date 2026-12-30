//! Stub for `src/data-update/apply.ts`.

use crate::errors::EbbError;
use serde_json::Value;

/// TS: `computeRuleDeltaSummary(rules: DataUpdateResult["rules"]): { totalBefore: number; totalAfter: number; delta: number; }`
pub fn compute_rule_delta_summary(_rules: &Value) -> Result<Value, EbbError> {
    todo!()
}

/// TS: `describeSource(info: { source: string; version: string }): { source: string; version: string }`
pub fn describe_source(_info: &Value) -> Result<Value, EbbError> {
    todo!()
}

/// TS: `ruleChanges(before: ActiveData, files: VerifiedDataBundle["bundle"]["files"]): Promise<DataUpdateResult["rules"]>`
pub fn rule_changes(_before: &Value, _files: &Value) -> Result<Value, EbbError> {
    todo!()
}

/// TS: `upToDateResult(current: ActiveInfo, rules: DataUpdateResult["rules"], cache: string, stamp: UpdateStamp): DataUpdateResult`
pub fn up_to_date_result(
    _current: &Value,
    _rules: &Value,
    _cache: &str,
    _stamp: &Value,
) -> Result<Value, EbbError> {
    todo!()
}

/// TS: `applyUpdate(pending: PendingUpdate, options: DataUpdateOptions): Promise<DataUpdateResult>`
pub fn apply_update(_pending: &Value, _options: &Value) -> Result<Value, EbbError> {
    todo!()
}

/// TS: `rollback(options: DataRollbackOptions = {}): Promise<DataUpdateResult>`
pub fn rollback(_options: Option<&Value>) -> Result<Value, EbbError> {
    todo!()
}
