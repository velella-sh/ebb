//! Stub for `src/cli/format/versions.ts`.

use crate::errors::EbbError;
use serde_json::Value;

/// TS: `formatVersionsText(result: VersionsOutput, predicted: readonly EolPrediction[] = [], colors?: Colors): string`
pub fn format_versions_text(
    _result: &Value,
    _predicted: Option<&[Value]>,
    _colors: Option<crate::cli::format::color::Colors>,
) -> Result<String, EbbError> {
    todo!()
}

/// TS: `formatVersionsMarkdown(result: VersionsOutput, predicted: readonly EolPrediction[] = []): string`
pub fn format_versions_markdown(
    _result: &Value,
    _predicted: Option<&[Value]>,
) -> Result<String, EbbError> {
    todo!()
}
