//! Stub for `src/data-update/runtime-support.ts`.
//!
//! Types to port: RuntimeSupport.
//!
//! Data to port: loadedRuntimeSupport.

use crate::errors::EbbError;
use serde_json::Value;

/// TS: `checkRuntimeSupport(row: RuntimeSupport | undefined, asOf?: string): Pick<Result, "runtimeSupport" | "stranded" | "runtimeStatus">`
pub fn check_runtime_support(
    _row: Option<&Value>,
    _as_of: Option<&str>,
) -> Result<Value, EbbError> {
    todo!()
}
