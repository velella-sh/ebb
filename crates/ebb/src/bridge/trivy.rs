//! Stub for `src/bridge/trivy.ts`.

use crate::errors::EbbError;
use serde_json::Value;

/// TS: `readTrivyReport(content: string | Record<string, unknown>): ScannerBridgeInput`
pub fn read_trivy_report(_content: &Value) -> Result<Value, EbbError> {
    todo!()
}
