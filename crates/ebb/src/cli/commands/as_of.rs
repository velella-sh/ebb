//! Stub for `src/cli/commands/as-of.ts`.

use crate::errors::EbbError;

/// TS: `runAsOf({ positionals, values, io, format, colors, noHint, failOn, minConfidence, inputError, }: Pick< CommandContext, "positionals" | "values" | "io" | "format" | "colors" | "noHint" | "failOn" | "minConfidence" | "inputError" >): Promise<number>`
pub fn run_as_of(_context: &mut crate::cli::context::CommandContext<'_>) -> Result<f64, EbbError> {
    todo!()
}
