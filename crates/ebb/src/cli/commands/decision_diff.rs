//! Stub for `src/cli/commands/decision-diff.ts`.

use crate::errors::EbbError;

/// TS: `runDecisionDiff({ positionals, values, io, json, format, inputError, }: Pick<CommandContext, "positionals" | "values" | "io" | "json" | "format" | "inputError">): Promise<number>`
pub fn run_decision_diff(
    _context: &mut crate::cli::context::CommandContext<'_>,
) -> Result<f64, EbbError> {
    todo!()
}
