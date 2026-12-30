//! Stub for `src/cli/commands/check.ts`.

use crate::errors::EbbError;

/// TS: `runCheck({ first, positionals, values, io, format, colors, noHint, failOn, minConfidence, inputError, }: Pick< CommandContext, "first" | "positionals" | "values" | "io" | "format" | "colors" | "noHint" | "failOn" | "minConfidence" | "inputError" >): Promise<number>`
pub fn run_check(_context: &mut crate::cli::context::CommandContext<'_>) -> Result<f64, EbbError> {
    todo!()
}
