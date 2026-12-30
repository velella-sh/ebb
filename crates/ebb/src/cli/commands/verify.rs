//! Stub for `src/cli/commands/verify.ts`.

use crate::errors::EbbError;

/// TS: `runVerify({ positionals, values, io, json, format, inputError, }: Pick<CommandContext, "positionals" | "values" | "io" | "json" | "format" | "inputError">): Promise<number>`
pub fn run_verify(_context: &mut crate::cli::context::CommandContext<'_>) -> Result<f64, EbbError> {
    todo!()
}
