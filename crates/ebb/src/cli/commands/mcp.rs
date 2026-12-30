//! Ported from `src/cli/commands/mcp.ts`. The server itself is `crate::mcp` (package E7).

use crate::cli::context::CommandContext;
use crate::cli::mcp_config::print_mcp_config;
use crate::errors::{EbbError, EbbErrorCode};
use crate::mcp::self_test::run_mcp_self_test;
use crate::mcp::server::McpServer;
use crate::mcp::transport::listen_stdio;

pub fn run_mcp(context: &mut CommandContext<'_>) -> Result<u8, EbbError> {
    if let Some(agent) = context.values.print_config.clone() {
        context.out(&print_mcp_config(&agent)?);
        return Ok(0);
    }
    if context.values.self_test {
        let result = run_mcp_self_test();
        if result.ok {
            context.out(&format!("{}\n", result.line));
            return Ok(0);
        }
        let message = result.error.as_deref().unwrap_or("MCP self-test failed.");
        let error = EbbError::new(EbbErrorCode::DataUnavailable, message);
        return Ok(context.fail(&error, 1, None));
    }
    // The server owns the process streams, as `runMcp` hands it `process.stdin` and `process.stdout`.
    let (input, output) = (std::io::stdin().lock(), std::io::stdout());
    listen_stdio(&mut McpServer::default(), input, output)?;
    Ok(0)
}
