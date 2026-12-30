//! Stub for `src/cli/commands/upcoming.ts`.

use crate::errors::EbbError;

/// TS: `runUpcoming({ positionals, values, io, format, enableColor, colors, }: Pick<CommandContext, "positionals" | "values" | "io" | "format" | "enableColor" | "colors">): Promise<number>`
pub fn run_upcoming(
    _context: &mut crate::cli::context::CommandContext<'_>,
) -> Result<f64, EbbError> {
    todo!()
}
