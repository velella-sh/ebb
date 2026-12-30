//! Stub for `src/cli/commands/stale.ts`.

use crate::errors::EbbError;

/// TS: `runStale({ values, io, format, }: Pick<CommandContext, "values" | "io" | "format">): Promise<number>`
pub fn run_stale(_context: &mut crate::cli::context::CommandContext<'_>) -> Result<f64, EbbError> {
    todo!()
}
