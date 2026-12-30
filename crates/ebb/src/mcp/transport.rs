//! Stub for `src/mcp/transport.ts`.
//!
//! Types to port: StdioTransportOptions.

use crate::errors::EbbError;
use serde_json::Value;

/// TS: `listenStdio(server: McpServer, options?: StdioTransportOptions): () => void`
pub fn listen_stdio(_server: &Value, _options: Option<&Value>) -> Result<Value, EbbError> {
    todo!()
}
