//! Stub for `src/cli/commands/update.ts`.

use crate::errors::EbbError;

/// TS: `runUpdate({ positionals, values, io, json, format, }: Pick<CommandContext, "positionals" | "values" | "io" | "json" | "format">): Promise<number>`
pub fn run_update(_context: &mut crate::cli::context::CommandContext<'_>) -> Result<f64, EbbError> {
    todo!()
}
