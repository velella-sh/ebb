//! Stub for `src/cli/commands/bridge.ts`.

use crate::errors::EbbError;

/// TS: `runBridge({ positionals, values, io, format, fail, inputError, }: Pick<CommandContext, "positionals" | "values" | "io" | "format" | "fail" | "inputError">): Promise<number>`
pub fn run_bridge(_context: &mut crate::cli::context::CommandContext<'_>) -> Result<f64, EbbError> {
    todo!()
}
