//! Stub for `src/cli/commands/forecast.ts`.

use crate::errors::EbbError;

/// TS: `runForecast({ values, io, format, colors, json, inputError, }: Pick<CommandContext, "json" | "values" | "io" | "format" | "colors" | "inputError">): Promise<number>`
pub fn run_forecast(
    _context: &mut crate::cli::context::CommandContext<'_>,
) -> Result<f64, EbbError> {
    todo!()
}
