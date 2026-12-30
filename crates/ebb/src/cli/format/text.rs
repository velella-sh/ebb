//! Stub for `src/cli/format/text.ts`.
//!
//! Types to port: TextFormatOptions.

use crate::errors::EbbError;
use serde_json::Value;

/// TS: `formatCheckText(purl: string, version: string, result: CheckResult, options?: TextFormatOptions): string`
pub fn format_check_text(
    _purl: &str,
    _version: &str,
    _result: &crate::types::result::CheckResult,
    _options: Option<&Value>,
) -> Result<String, EbbError> {
    todo!()
}

/// TS: `formatCheckAllText(items: CheckAllItem[], outcome: CheckAllResult, options?: TextFormatOptions): string`
pub fn format_check_all_text(
    _items: &[crate::types::result::CheckAllItem],
    _outcome: &crate::types::result::CheckAllResult,
    _options: Option<&Value>,
) -> Result<String, EbbError> {
    todo!()
}

/// TS: `formatReplacementText(purl: string, version: string, { replacement, replacements, noSuccessor }: ReplacementDetails): string`
pub fn format_replacement_text(
    _purl: &str,
    _version: &str,
    _context: &Value,
) -> Result<String, EbbError> {
    todo!()
}

/// TS: `formatRulesText(purl: string, rules: RegistryV2Rule[]): string`
pub fn format_rules_text(
    _purl: &str,
    _rules: &[crate::types::registry::RegistryRule],
) -> Result<String, EbbError> {
    todo!()
}

/// TS: `formatUpcomingText(result: UpcomingResult, options?: TextFormatOptions): string`
pub fn format_upcoming_text(_result: &Value, _options: Option<&Value>) -> Result<String, EbbError> {
    todo!()
}

/// TS: `formatRecentText(result: RecentResult, options?: TextFormatOptions): string`
pub fn format_recent_text(_result: &Value, _options: Option<&Value>) -> Result<String, EbbError> {
    todo!()
}

/// TS: `formatForecastText(forecast: Forecast, options?: TextFormatOptions): string`
pub fn format_forecast_text(
    _forecast: &Value,
    _options: Option<&Value>,
) -> Result<String, EbbError> {
    todo!()
}
