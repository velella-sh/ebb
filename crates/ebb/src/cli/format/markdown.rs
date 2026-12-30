//! Stub for `src/cli/format/markdown.ts`.
//!
//! Types to port: MarkdownFormatOptions.

use crate::errors::EbbError;
use serde_json::Value;

/// TS: `formatCheckMarkdown(purl: string, version: string, result: CheckResult, options?: MarkdownFormatOptions): string`
pub fn format_check_markdown(
    _purl: &str,
    _version: &str,
    _result: &crate::types::result::CheckResult,
    _options: Option<&Value>,
) -> Result<String, EbbError> {
    todo!()
}

/// TS: `formatCheckAllMarkdown(items: CheckAllItem[], outcome: CheckAllResult, options?: MarkdownFormatOptions): string`
pub fn format_check_all_markdown(
    _items: &[crate::types::result::CheckAllItem],
    _outcome: &crate::types::result::CheckAllResult,
    _options: Option<&Value>,
) -> Result<String, EbbError> {
    todo!()
}

/// TS: `formatReplacementMarkdown(purl: string, version: string, { replacement, replacements, noSuccessor }: ReplacementDetails): string`
pub fn format_replacement_markdown(
    _purl: &str,
    _version: &str,
    _context: &Value,
) -> Result<String, EbbError> {
    todo!()
}

/// TS: `formatRulesMarkdown(purl: string, rules: RegistryV2Rule[]): string`
pub fn format_rules_markdown(
    _purl: &str,
    _rules: &[crate::types::registry::RegistryRule],
) -> Result<String, EbbError> {
    todo!()
}

/// TS: `formatStaleMarkdown(result: StaleResult): string`
pub fn format_stale_markdown(_result: &Value) -> Result<String, EbbError> {
    todo!()
}

/// TS: `formatUpcomingMarkdown(result: UpcomingResult): string`
pub fn format_upcoming_markdown(_result: &Value) -> Result<String, EbbError> {
    todo!()
}

/// TS: `formatRecentMarkdown(result: RecentResult): string`
pub fn format_recent_markdown(_result: &Value) -> Result<String, EbbError> {
    todo!()
}

/// TS: `formatForecastMarkdown(forecast: Forecast): string`
pub fn format_forecast_markdown(_forecast: &Value) -> Result<String, EbbError> {
    todo!()
}
