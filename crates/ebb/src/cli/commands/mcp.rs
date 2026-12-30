//! Ported from `src/cli/commands/mcp.ts`. The server itself is `crate::mcp` (package E7).

use serde_json::Value;

use crate::cli::context::CommandContext;
use crate::cli::mcp_config::print_mcp_config;
use crate::errors::{EbbError, EbbErrorCode};
use crate::mcp::self_test::run_mcp_self_test;
use crate::mcp::transport::listen_stdio;

pub fn run_mcp(context: &mut CommandContext<'_>) -> Result<u8, EbbError> {
    if let Some(agent) = context.values.print_config.clone() {
        context.out(&print_mcp_config(&agent)?);
        return Ok(0);
    }
    if context.values.self_test {
        let result = run_mcp_self_test()?;
        if result["ok"] == true {
            context.out(&format!(
                "{}\n",
                result["line"].as_str().unwrap_or_default()
            ));
            return Ok(0);
        }
        let message = result["error"].as_str().unwrap_or("MCP self-test failed.");
        let error = EbbError::new(EbbErrorCode::DataUnavailable, message);
        return Ok(context.fail(&error, 1, None));
    }
    listen_stdio(&Value::Null, None)?;
    Ok(0)
}
