//! Stub for `src/cli/format/openmetrics.ts`.
//!
//! Types to port: OpenMetricsFormatOptions.

use crate::errors::EbbError;
use serde_json::Value;

/// TS: `escapeOpenMetricsLabel(val: string): string`
pub fn escape_open_metrics_label(_val: &str) -> Result<String, EbbError> {
    todo!()
}

/// TS: `formatCheckAllOpenMetrics(items: CheckAllItem[], outcome: CheckAllResult, options?: OpenMetricsFormatOptions): string`
pub fn format_check_all_open_metrics(
    _items: &[crate::types::result::CheckAllItem],
    _outcome: &crate::types::result::CheckAllResult,
    _options: Option<&Value>,
) -> Result<String, EbbError> {
    todo!()
}

/// TS: `formatUpcomingOpenMetrics(result: UpcomingResult, options?: OpenMetricsFormatOptions): string`
pub fn format_upcoming_open_metrics(
    _result: &Value,
    _options: Option<&Value>,
) -> Result<String, EbbError> {
    todo!()
}
