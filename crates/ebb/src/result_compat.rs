//! Stub for `src/result-compat.ts`.

use crate::errors::EbbError;
use serde_json::Value;

/// TS: `fromLookupProduct(old: LookupResult, asOf?: string): Result`
pub fn from_lookup_product(
    _old: &Value,
    _as_of: Option<&str>,
) -> Result<crate::types::result::CheckResult, EbbError> {
    todo!()
}
