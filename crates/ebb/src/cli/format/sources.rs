//! Stub for `src/cli/format/sources.ts`.
//!
//! Types to port: FormatSourcesOptions.

use crate::errors::EbbError;
use serde_json::Value;

/// TS: `formatSourcesText(result: SourcesOfResult, options: FormatSourcesOptions = {}): string`
pub fn format_sources_text(_result: &Value, _options: Option<&Value>) -> Result<String, EbbError> {
    todo!()
}

/// TS: `formatSourcesMarkdown(result: SourcesOfResult): string`
pub fn format_sources_markdown(_result: &Value) -> Result<String, EbbError> {
    todo!()
}
