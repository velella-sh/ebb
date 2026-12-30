//! Stub for `src/first-clean-version.ts`.
//!
//! Types to port: FirstCleanVersionOptions, FirstCleanRelease, FirstCleanVersionResult.

use crate::errors::EbbError;
use serde_json::Value;

/// TS: `findFirstCleanVersion(graph: DependencyGraph, purl: string, options: FirstCleanVersionOptions): Promise<FirstCleanVersionResult>`
pub fn find_first_clean_version(
    _graph: &Value,
    _purl: &str,
    _options: &Value,
) -> Result<Value, EbbError> {
    todo!()
}
