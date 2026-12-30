//! Stub for `src/cli/commands/rules.ts`.

use crate::errors::EbbError;

/// TS: `runRules({ positionals, values, io, format, inputError, }: Pick<CommandContext, "positionals" | "values" | "io" | "format" | "inputError">): Promise<number>`
pub fn run_rules(_context: &mut crate::cli::context::CommandContext<'_>) -> Result<f64, EbbError> {
    todo!()
}
