//! Stub for `src/cli/commands/check-all.ts`.

use crate::errors::EbbError;

/// TS: `runCheckAll({ positionals, values, io, format, colors, noHint, failOn, minConfidence, inputError, }: Pick< CommandContext, "positionals" | "values" | "io" | "format" | "colors" | "noHint" | "failOn" | "minConfidence" | "inputError" >): Promise<number>`
pub fn run_check_all(
    _context: &mut crate::cli::context::CommandContext<'_>,
) -> Result<f64, EbbError> {
    todo!()
}
