//! Stub for `src/cli/commands/recent.ts`.

use crate::errors::EbbError;

/// TS: `runRecent({ positionals, values, io, format, colors, }: Pick<CommandContext, "positionals" | "values" | "io" | "format" | "colors">): Promise<number>`
pub fn run_recent(_context: &mut crate::cli::context::CommandContext<'_>) -> Result<f64, EbbError> {
    todo!()
}
