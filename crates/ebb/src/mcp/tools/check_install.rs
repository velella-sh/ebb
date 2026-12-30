//! Stub for `src/mcp/tools/check_install.ts`.
//!
//! Data to port: checkInstallTool.

use crate::errors::EbbError;
use serde_json::Value;

/// TS: `tokenizeCommandLine(cmd: string): string[]`
pub fn tokenize_command_line(_cmd: &str) -> Result<Vec<String>, EbbError> {
    todo!()
}

/// TS: `parseInstallCommand(command: string): { items: CheckAllItem[]; ecosystem: string }`
pub fn parse_install_command(_command: &str) -> Result<Value, EbbError> {
    todo!()
}
