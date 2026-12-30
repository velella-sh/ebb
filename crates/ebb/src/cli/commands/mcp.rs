//! Stub for `src/cli/commands/mcp.ts`.

use crate::errors::EbbError;

/// TS: `runMcp({ values, io, fail }: Pick<CommandContext, "values" | "io" | "fail">): Promise<number>`
pub fn run_mcp(_context: &mut crate::cli::context::CommandContext<'_>) -> Result<f64, EbbError> {
    todo!()
}
