//! Stub for `src/cli.ts`.

pub mod cache;
pub mod commands;
pub mod confidence;
pub mod context;
pub mod contract;
pub mod errors;
pub mod format;
pub mod help;
pub mod input;
pub mod line_states;
pub mod mcp_config;
pub mod release_log;
pub mod severity;
pub mod stdin;

use crate::errors::EbbError;

/// TS: `runCli(args: string[], io: CliIo = { stdout: process.stdout, stderr: process.stderr, stdin: process.stdin }): Promise<number>`
pub fn run_cli(
    _args: &[String],
    _io: &mut crate::cli::context::CliIo<'_>,
) -> Result<f64, EbbError> {
    todo!()
}

/// TS: `startCli(args: string[]): Promise<void>`
pub fn start_cli(_args: &[String]) -> Result<(), EbbError> {
    todo!()
}
