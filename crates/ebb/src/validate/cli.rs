//! Stub for `src/validate/cli.ts`.

use crate::errors::EbbError;

/// TS: `runValidate(args: string[], io: CliIo): Promise<number>`
pub fn run_validate(
    _args: &[String],
    _io: &mut crate::cli::context::CliIo<'_>,
) -> Result<f64, EbbError> {
    todo!()
}
