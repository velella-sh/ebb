//! Ported from `src/mcp/types.ts`. Messages and definitions stay JSON values, in the order TypeScript writes keys.

use crate::errors::EbbError;
use serde_json::{Map, Value};

/// `args` to a tool result. An error becomes an `isError` result.
pub type ToolHandler = Box<dyn Fn(&Map<String, Value>) -> Result<Value, EbbError> + Send>;
/// The requested URI to `{ contents }`. An error becomes a JSON-RPC error.
pub type ResourceHandler = Box<dyn Fn(&str) -> Result<Value, EbbError> + Send>;

pub struct McpTool {
    pub definition: Value,
    pub handler: ToolHandler,
}

pub struct McpResource {
    pub definition: Value,
    pub handler: ResourceHandler,
}
