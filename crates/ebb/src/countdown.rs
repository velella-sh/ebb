//! Stub for `src/countdown.ts`.
//!
//! Types to port: CountdownColor, CountdownRow, CountdownRowsOptions, CountdownRenderOptions, CountdownIo, CountdownOptions.
//!
//! Data to port: COUNTDOWN_WINDOW_MONTHS, COUNTDOWN_WINDOW_DAYS, DEFAULT_COUNTDOWN_LIMIT, COUNTDOWN_TICK_MS, COUNTDOWN_MAX_TICKS, COUNTDOWN_BAR_WIDTH.

use crate::errors::EbbError;
use serde_json::Value;

/// TS: `countdownColor(remainingSeconds: number): CountdownColor`
pub fn countdown_color(_remaining_seconds: f64) -> Result<Value, EbbError> {
    todo!()
}

/// TS: `formatCountdown(remainingSeconds: number): string`
pub fn format_countdown(_remaining_seconds: f64) -> Result<String, EbbError> {
    todo!()
}

/// TS: `buildCountdownRows(forecast: Forecast, options: CountdownRowsOptions): CountdownRow[]`
pub fn build_countdown_rows(_forecast: &Value, _options: &Value) -> Result<Vec<Value>, EbbError> {
    todo!()
}

/// TS: `buildCountdownRowsFromUpcoming(items: readonly { title?: string; purl?: string; deadline: string; ruleId: string }[], options: { now: number; limit?: number | undefined }): CountdownRow[]`
pub fn build_countdown_rows_from_upcoming(
    _items: &[Value],
    _options: &Value,
) -> Result<Vec<Value>, EbbError> {
    todo!()
}

/// TS: `renderCountdown(rows: readonly CountdownRow[], options: CountdownRenderOptions = {}): string`
pub fn render_countdown(_rows: &[Value], _options: Option<&Value>) -> Result<String, EbbError> {
    todo!()
}

/// TS: `renderCountdownJson(rows: readonly CountdownRow[], now: number): string`
pub fn render_countdown_json(_rows: &[Value], _now: f64) -> Result<String, EbbError> {
    todo!()
}

/// TS: `runCountdown(options: CountdownOptions): Promise<number>`
pub fn run_countdown(_options: &Value) -> Result<f64, EbbError> {
    todo!()
}
