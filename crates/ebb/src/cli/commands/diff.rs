//! Stub for `src/cli/commands/diff.ts`.

use crate::errors::EbbError;

/// TS: `runDiff({ positionals, values, io, json, format, enableColor, }: Pick<CommandContext, "positionals" | "values" | "io" | "json" | "format" | "enableColor">): Promise<number>`
pub fn run_diff(_context: &mut crate::cli::context::CommandContext<'_>) -> Result<f64, EbbError> {
    todo!()
}
