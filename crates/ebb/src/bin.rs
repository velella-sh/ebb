//! Stub for `src/bin.ts`.
//!
//! Data to port: MIN_NODE_MAJOR.

use crate::errors::EbbError;
use serde_json::Value;

/// TS: `nodeMajor(version: string = process.version): number`
pub fn node_major(_version: Option<&str>) -> Result<f64, EbbError> {
    todo!()
}

/// TS: `readEnginesNodeRequirement(): string`
pub fn read_engines_node_requirement() -> Result<String, EbbError> {
    todo!()
}

/// TS: `unsupportedNodeMessage(required: string = readEnginesNodeRequirement(), version: string = process.version): string`
pub fn unsupported_node_message(
    _required: Option<&str>,
    _version: Option<&str>,
) -> Result<String, EbbError> {
    todo!()
}

/// TS: `ensureNodeMeetsEngines(version: string = process.version): { ok: true } | { ok: false; message: string }`
pub fn ensure_node_meets_engines(_version: Option<&str>) -> Result<Value, EbbError> {
    todo!()
}
