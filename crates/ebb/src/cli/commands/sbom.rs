//! Stub for `src/cli/commands/sbom.ts`.

use crate::errors::EbbError;

/// TS: `runSbom(args: string[], io: CliIo): Promise<number>`
pub fn run_sbom(
    _args: &[String],
    _io: &mut crate::cli::context::CliIo<'_>,
) -> Result<f64, EbbError> {
    todo!()
}
