//! Stub for `src/bridge/merge.ts`.
//!
//! Types to port: MergeBridgeOptions.

use crate::errors::EbbError;
use serde_json::Value;

/// TS: `mergeBridgeReport(input: ScannerBridgeInput, options?: MergeBridgeOptions): CombinedBridgeReport`
pub fn merge_bridge_report(_input: &Value, _options: Option<&Value>) -> Result<Value, EbbError> {
    todo!()
}

/// TS: `formatBridgeMarkdown(report: CombinedBridgeReport): string`
pub fn format_bridge_markdown(_report: &Value) -> Result<String, EbbError> {
    todo!()
}
