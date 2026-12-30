//! Stub for `src/cli/commands/versions.ts`.

use crate::errors::EbbError;

/// TS: `runVersions({ positionals, values, io, format, colors, inputError, }: Pick<CommandContext, "positionals" | "values" | "io" | "format" | "colors" | "inputError">): Promise<number>`
pub fn run_versions(
    _context: &mut crate::cli::context::CommandContext<'_>,
) -> Result<f64, EbbError> {
    todo!()
}
