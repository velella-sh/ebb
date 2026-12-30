//! Stub for `src/check-all-core.ts`.
//!
//! Types to port: CheckAllItem, CheckAllErrorCode, CheckAllError, CheckAllEntry, CheckAllSummary, CheckAllResult.

use crate::errors::EbbError;
use serde_json::Value;

/// TS: `isCheckAllError(entry: CheckAllEntry): entry is CheckAllError`
pub fn is_check_all_error(_entry: &crate::types::result::CheckAllEntry) -> bool {
    todo!()
}

/// TS: `checkAllWith(items: Iterable<CheckAllItem>, evaluate: (purl: string, version: string) => CheckResult): CheckAllResult`
pub fn check_all_with(
    _items: &[crate::types::result::CheckAllItem],
    _evaluate: &Value,
) -> Result<crate::types::result::CheckAllResult, EbbError> {
    todo!()
}

/// TS: `checkAll(items: Iterable<CheckAllItem>, options?: CheckOptions): CheckAllResult`
pub fn check_all(
    _items: &[crate::types::result::CheckAllItem],
    _options: Option<&Value>,
) -> Result<crate::types::result::CheckAllResult, EbbError> {
    todo!()
}
