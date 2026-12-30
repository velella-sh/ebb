//! Stub for `src/cli/release-log.ts`.
//!
//! Types to port: ReleaseLogCliOptions, ReleaseLogIo.

use crate::errors::EbbError;
use serde_json::Value;

/// TS: `runReleaseLog(options: ReleaseLogCliOptions, io: ReleaseLogIo): number`
pub fn run_release_log(
    _options: &Value,
    _io: &mut crate::cli::context::CliIo<'_>,
) -> Result<f64, EbbError> {
    todo!()
}
