//! Stub for `src/cli/commands/timeline.ts`.

use crate::errors::EbbError;

/// TS: `runTimeline({ first, positionals, values, io, format, inputError, }: Pick<CommandContext, "first" | "positionals" | "values" | "io" | "format" | "inputError">): Promise<number>`
pub fn run_timeline(
    _context: &mut crate::cli::context::CommandContext<'_>,
) -> Result<f64, EbbError> {
    todo!()
}
