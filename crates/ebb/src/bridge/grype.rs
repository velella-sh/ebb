//! Stub for `src/bridge/grype.ts`.

use crate::errors::EbbError;
use serde_json::Value;

/// TS: `readSyftReport(content: string | Record<string, unknown>): ScannerBridgeInput`
pub fn read_syft_report(_content: &Value) -> Result<Value, EbbError> {
    todo!()
}

/// TS: `readGrypeReport(content: string | Record<string, unknown>): ScannerBridgeInput`
pub fn read_grype_report(_content: &Value) -> Result<Value, EbbError> {
    todo!()
}
