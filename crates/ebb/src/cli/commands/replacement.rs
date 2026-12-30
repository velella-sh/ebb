//! Stub for `src/cli/commands/replacement.ts`.

use crate::errors::EbbError;

/// TS: `runReplacement({ positionals, io, format, inputError, }: Pick<CommandContext, "positionals" | "io" | "format" | "inputError">): Promise<number>`
pub fn run_replacement(
    _context: &mut crate::cli::context::CommandContext<'_>,
) -> Result<f64, EbbError> {
    todo!()
}
