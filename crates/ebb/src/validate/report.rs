//! Stub for `src/validate/report.ts`.
//!
//! Types to port: Format.

use crate::errors::EbbError;
use serde_json::Value;

/// TS: `validationReport(format: Format, file: string, diagnostics: Diagnostic[]): string`
pub fn validation_report(
    _format: &Value,
    _file: &str,
    _diagnostics: &[Value],
) -> Result<String, EbbError> {
    todo!()
}
