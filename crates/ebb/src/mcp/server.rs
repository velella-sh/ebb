//! Stub for `src/mcp/server.ts`.

use crate::errors::EbbError;
use serde_json::Value;

pub struct McpServer;

impl McpServer {
    /// TS: `registerTool(tool: McpTool): void`
    pub fn register_tool(&mut self, _tool: &Value) -> Result<(), EbbError> {
        todo!()
    }

    /// TS: `getTool(name: string): McpTool | undefined`
    pub fn get_tool(&mut self, _name: &str) -> Result<Option<Value>, EbbError> {
        todo!()
    }

    /// TS: `registerResource(resource: McpResource): void`
    pub fn register_resource(&mut self, _resource: &Value) -> Result<(), EbbError> {
        todo!()
    }

    /// TS: `getResource(uri: string): McpResource | undefined`
    pub fn get_resource(&mut self, _uri: &str) -> Result<Option<Value>, EbbError> {
        todo!()
    }

    /// TS: `handleMessage(raw: unknown): Promise<JsonRpcResponse | null>`
    pub fn handle_message(&mut self, _raw: &Value) -> Result<Option<Value>, EbbError> {
        todo!()
    }

    /// TS: `isInitialized(): boolean`
    pub fn is_initialized(&mut self) -> Result<bool, EbbError> {
        todo!()
    }
}
