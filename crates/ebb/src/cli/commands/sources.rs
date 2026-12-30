//! Stub for `src/cli/commands/sources.ts`.

use crate::errors::EbbError;

/// TS: `runSources({ positionals, values, io, format, colors, inputError, }: Pick<CommandContext, "positionals" | "values" | "io" | "format" | "colors" | "inputError">): Promise<number>`
pub fn run_sources(
    _context: &mut crate::cli::context::CommandContext<'_>,
) -> Result<f64, EbbError> {
    todo!()
}
