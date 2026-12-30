//! Stub for `src/cli/commands/data-status.ts`.

use crate::errors::EbbError;

/// TS: `runDataStatus({ values, io, format, colors, }: Pick<CommandContext, "values" | "io" | "format" | "colors">): Promise<number>`
pub fn run_data_status(
    _context: &mut crate::cli::context::CommandContext<'_>,
) -> Result<f64, EbbError> {
    todo!()
}
