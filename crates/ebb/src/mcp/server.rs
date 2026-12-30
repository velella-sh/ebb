//! Ported from `src/mcp/server.ts`.

use indexmap::IndexMap;
use serde_json::{Map, Value, json};

use super::format::tool_error;
use super::package_meta::read_installed_package_meta;
use super::types::{McpResource, McpTool, ResourceHandler, ToolHandler};
use crate::data_source::get_active_data_sync;
use crate::errors::{EbbError, EbbErrorCode};
use crate::upcoming::today;

const LATEST_PROTOCOL_VERSION: &str = "2024-11-05";
const FOLLOW_SCHEMA: &str = "Call tools/list and follow the selected tool's input schema.";

/// `tools/list` and `resources/list` as TypeScript answers them, written by `rust/record-e7.mjs`.
const DEFINITIONS: &str = include_str!("definitions.json");

fn internal(message: impl Into<String>) -> EbbError {
    EbbError::new(EbbErrorCode::Internal, message)
}

/// JavaScript truthiness of a JSON value.
fn truthy(value: &Value) -> bool {
    match value {
        Value::Null => false,
        Value::Bool(value) => *value,
        Value::Number(number) => number.as_f64().is_some_and(|number| number != 0.0),
        Value::String(text) => !text.is_empty(),
        _ => true,
    }
}

/// Adds `asOf` and `dataVersion` to every structured result of a built-in tool.
fn with_result_context(definition: &Value, handler: ToolHandler) -> ToolHandler {
    let properties = definition["inputSchema"]["properties"].clone();
    Box::new(move |args| {
        let day_now = today();
        let mut result = handler(args)?;
        if result["isError"] == true || !result["structuredContent"].is_object() {
            return Ok(result);
        }
        let Some(output) = result["structuredContent"].as_object_mut() else {
            return Ok(result);
        };
        // `(properties.as_of && args.as_of) || (properties.asOf && args.asOf)`.
        let day = ["as_of", "asOf"]
            .into_iter()
            .filter(|name| properties.get(*name).is_some())
            .find_map(|name| args.get(name).filter(|value| truthy(value)));
        let as_of = match (output.get("asOf"), day) {
            (Some(Value::String(found)), _) => found.clone(),
            (_, Some(Value::String(day))) => crate::purl::js_trim(day).to_owned(),
            _ => day_now,
        };
        let data_version = output.get("dataVersion").cloned().unwrap_or_else(|| {
            get_active_data_sync().map_or(Value::Null, |data| data.info.version.clone().into())
        });
        output.insert("asOf".to_owned(), as_of.into());
        output.insert("dataVersion".to_owned(), data_version);
        Ok(result)
    })
}

/// The server's answers to JSON-RPC messages.
pub struct McpServer {
    info: Value,
    tools: IndexMap<String, McpTool>,
    resources: IndexMap<String, McpResource>,
    initialized: bool,
    builtins: bool,
}

impl Default for McpServer {
    fn default() -> Self {
        let meta = read_installed_package_meta();
        Self::new(meta.name, meta.version)
    }
}

impl McpServer {
    pub fn new(name: &str, version: &str) -> Self {
        Self {
            info: json!({ "name": name, "version": version }),
            tools: IndexMap::new(),
            resources: IndexMap::new(),
            initialized: false,
            builtins: false,
        }
    }

    /// Registers the built-in tools and resources on first use.
    fn ensure_builtins(&mut self) -> Result<(), EbbError> {
        if self.builtins {
            return Ok(());
        }
        let definitions: Value =
            serde_json::from_str(DEFINITIONS).map_err(|error| internal(error.to_string()))?;
        for definition in definitions["tools"].as_array().into_iter().flatten() {
            let name = definition["name"].as_str().unwrap_or_default();
            let handler = super::tools::handler(name)
                .ok_or_else(|| internal(format!("No handler for tool \"{name}\"")))?;
            self.register_tool(McpTool {
                definition: definition.clone(),
                handler: with_result_context(definition, handler),
            });
        }
        for definition in definitions["resources"].as_array().into_iter().flatten() {
            let uri = definition["uri"].as_str().unwrap_or_default();
            let handler: ResourceHandler = super::resources::handler(uri)?;
            self.register_resource(McpResource {
                definition: definition.clone(),
                handler,
            });
        }
        self.builtins = true;
        Ok(())
    }

    pub fn register_tool(&mut self, tool: McpTool) {
        let name = tool.definition["name"].as_str().unwrap_or_default();
        self.tools.insert(name.to_owned(), tool);
    }

    pub fn get_tool(&self, name: &str) -> Option<&McpTool> {
        self.tools.get(name)
    }

    pub fn register_resource(&mut self, resource: McpResource) {
        let uri = resource.definition["uri"].as_str().unwrap_or_default();
        self.resources.insert(uri.to_owned(), resource);
    }

    pub fn get_resource(&self, uri: &str) -> Option<&McpResource> {
        let base = uri.split('?').next().unwrap_or(uri);
        self.resources.get(uri).or_else(|| self.resources.get(base))
    }

    /// The reply to one message, or `None` for a notification.
    pub fn handle_message(&mut self, raw: &Value) -> Option<Value> {
        let invalid = |id: Value, message: &str| {
            Some(
                json!({ "jsonrpc": "2.0", "id": id, "error": { "code": -32600, "message": message } }),
            )
        };
        if !raw.is_object() && !raw.is_array() {
            return invalid(Value::Null, "Invalid Request: expected object");
        }
        let id = raw.get("id");
        let method = raw.get("method").and_then(Value::as_str);
        let Some(method) = method.filter(|_| raw["jsonrpc"] == "2.0") else {
            let id = id.filter(|id| id.is_number() || id.is_string());
            return invalid(
                id.cloned().unwrap_or_default(),
                "Invalid Request: jsonrpc must be '2.0' and method must be a string",
            );
        };
        let Some(id) = id.filter(|id| !id.is_null()) else {
            if method == "notifications/initialized" {
                self.initialized = true;
            }
            return None;
        };
        Some(match self.handle_method(method, raw.get("params")) {
            Ok(result) => json!({ "jsonrpc": "2.0", "id": id, "result": result }),
            Err(error) => json!({
                "jsonrpc": "2.0",
                "id": id,
                "error": { "code": -32603, "message": error.message },
            }),
        })
    }

    fn handle_method(&mut self, method: &str, params: Option<&Value>) -> Result<Value, EbbError> {
        match method {
            "initialize" => Ok(json!({
                "protocolVersion": LATEST_PROTOCOL_VERSION,
                "capabilities": { "tools": {}, "resources": {} },
                "serverInfo": self.info,
            })),
            "ping" => Ok(json!({})),
            "tools/list" => {
                self.ensure_builtins()?;
                let tools: Vec<&Value> = self.tools.values().map(|tool| &tool.definition).collect();
                Ok(json!({ "tools": tools }))
            }
            "tools/call" => {
                self.ensure_builtins()?;
                Ok(self.handle_tool_call(params))
            }
            "resources/list" => {
                self.ensure_builtins()?;
                let resources: Vec<&Value> = self
                    .resources
                    .values()
                    .map(|resource| &resource.definition)
                    .collect();
                Ok(json!({ "resources": resources }))
            }
            "resources/read" => {
                self.ensure_builtins()?;
                self.handle_resource_read(params)
            }
            _ => Err(internal(format!("Method not found: {method}"))),
        }
    }

    fn handle_tool_call(&self, params: Option<&Value>) -> Value {
        let refuse = |message: String| {
            let mut error = internal(message);
            error.suggested_step = Some(FOLLOW_SCHEMA.to_owned());
            tool_error(&error)
        };
        let Some(params) = params.filter(|params| params.is_object() || params.is_array()) else {
            return refuse("params must be an object with name and arguments".to_owned());
        };
        let Some(name) = params.get("name").and_then(Value::as_str) else {
            return refuse("tool name must be a string".to_owned());
        };
        let Some(tool) = self.tools.get(name) else {
            return refuse(format!("Unknown tool \"{name}\""));
        };
        let empty = Map::new();
        let args = params.get("arguments").and_then(Value::as_object);
        (tool.handler)(args.unwrap_or(&empty)).unwrap_or_else(|error| tool_error(&error))
    }

    fn handle_resource_read(&self, params: Option<&Value>) -> Result<Value, EbbError> {
        let Some(params) = params.filter(|params| params.is_object() || params.is_array()) else {
            return Err(internal("Invalid params: expected object with uri"));
        };
        let Some(uri) = params.get("uri").and_then(Value::as_str) else {
            return Err(internal("Invalid params: uri must be a string"));
        };
        let Some(resource) = self.get_resource(uri) else {
            return Err(internal(format!("Resource not found: {uri}")));
        };
        (resource.handler)(uri)
    }

    pub fn is_initialized(&self) -> bool {
        self.initialized
    }
}
