//! Stub for `src/cli/confidence.ts`.

use crate::errors::EbbError;

/// TS: `filterResultByMinConfidence(result: CheckResult, minConfidence?: string): CheckResult`
pub fn filter_result_by_min_confidence(
    _result: &crate::types::result::CheckResult,
    _min_confidence: Option<&str>,
) -> Result<crate::types::result::CheckResult, EbbError> {
    todo!()
}

/// TS: `filterCheckAllByMinConfidence(outcome: CheckAllResult, minConfidence?: string): CheckAllResult`
pub fn filter_check_all_by_min_confidence(
    _outcome: &crate::types::result::CheckAllResult,
    _min_confidence: Option<&str>,
) -> Result<crate::types::result::CheckAllResult, EbbError> {
    todo!()
}
