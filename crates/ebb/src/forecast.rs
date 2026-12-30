//! Stub for `src/forecast.ts`.
//!
//! Types to port: ForecastEvent, ForecastMonth, Forecast.
//!
//! Data to port: DEFAULT_FORECAST_MONTHS, MAX_FORECAST_MONTHS.

use crate::errors::EbbError;
use serde_json::Value;

/// TS: `addDays(date: string, days: number): string`
pub fn add_days(_date: &str, _days: f64) -> Result<String, EbbError> {
    todo!()
}

/// TS: `addMonths(date: string, months: number): string`
pub fn add_months(_date: &str, _months: f64) -> Result<String, EbbError> {
    todo!()
}

/// TS: `buildForecast(result: LifecycleScan, rules: readonly RegistryV2Rule[], today: string, months = DEFAULT_FORECAST_MONTHS): Forecast`
pub fn build_forecast(
    _result: &crate::types::domain::LifecycleScan,
    _rules: &[crate::types::registry::RegistryRule],
    _today: &str,
    _months: Option<&Value>,
) -> Result<Value, EbbError> {
    todo!()
}

/// TS: `renderForecastText(forecast: Forecast): string`
pub fn render_forecast_text(_forecast: &Value) -> Result<String, EbbError> {
    todo!()
}
