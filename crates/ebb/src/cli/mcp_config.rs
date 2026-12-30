//! Stub for `src/cli/mcp-config.ts`.
//!
//! Types to port: McpAgentConfig.
//!
//! Data to port: MCP_PRINT_CONFIG_AGENTS.

use crate::errors::EbbError;
use serde_json::Value;

/// TS: `getMcpAgentConfig(agent: string): McpAgentConfig`
pub fn get_mcp_agent_config(_agent: &str) -> Result<Value, EbbError> {
    todo!()
}

/// TS: `printMcpConfig(agent: string): string`
pub fn print_mcp_config(_agent: &str) -> Result<String, EbbError> {
    todo!()
}
