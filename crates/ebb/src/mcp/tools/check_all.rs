//! Stub for `src/mcp/tools/check_all.ts`.
//!
//! Data to port: checkAllTool.

use crate::errors::EbbError;
use serde_json::Value;

/// TS: `normalizeBatchItems(rawList: unknown): CheckAllItem[]`
pub fn normalize_batch_items(
    _raw_list: &Value,
) -> Result<Vec<crate::types::result::CheckAllItem>, EbbError> {
    todo!()
}
