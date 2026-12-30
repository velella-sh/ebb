//! Stub for `src/cli/contract.ts`.
//!
//! Data to port: standaloneCommands, commands.

use crate::errors::EbbError;
use serde_json::Value;

/// TS: `findCommand(name: string): Command | undefined`
pub fn find_command(_name: &str) -> Result<Option<Value>, EbbError> {
    todo!()
}
