//! Ported from `src/mcp/self-test.ts`.

use serde_json::{Value, json};

use super::server::McpServer;
use crate::data_status::{DataStatusOptions, data_status};
use crate::validate::js::parse;
use crate::version::VERSION;

pub struct McpSelfTestResult {
    pub ok: bool,
    pub line: String,
    pub error: Option<String>,
}

const KNOWN_PURL: &str = "pkg:npm/request@2.88.2";

fn check_known() -> Result<String, String> {
    let status = data_status(&DataStatusOptions::default()).map_err(|error| error.message)?;
    let response = McpServer::new("@velella/ebb", VERSION)
        .handle_message(&json!({
            "jsonrpc": "2.0",
            "id": 1,
            "method": "tools/call",
            "params": { "name": "check", "arguments": { "purl": KNOWN_PURL } },
        }))
        .ok_or("no response from check tool")?;
    if let Some(message) = response["error"]["message"].as_str() {
        return Err(message.to_owned());
    }
    let result = &response["result"];
    let text = result["content"][0]["text"].as_str().unwrap_or_default();
    if result["isError"] == true {
        return Err(text.to_owned());
    }
    let payload = parse(text).unwrap_or(Value::Null);
    if payload["status"] != "deprecated" {
        let found = payload["status"].as_str().unwrap_or("unknown");
        return Err(format!(
            "check failed: expected status \"deprecated\", got \"{found}\""
        ));
    }
    Ok(format!(
        "ebb mcp self-test ok (@velella/ebb {VERSION}, data {})",
        status.version
    ))
}

/// Loads the data and runs one known check through the tool handler, without the stdio loop.
pub fn run_mcp_self_test() -> McpSelfTestResult {
    match check_known() {
        Ok(line) => McpSelfTestResult {
            ok: true,
            line,
            error: None,
        },
        Err(message) => McpSelfTestResult {
            ok: false,
            line: String::new(),
            // TypeScript words a wrong status "self-test check failed".
            error: Some(if message.starts_with("check failed") {
                format!("self-test {message}")
            } else {
                format!("self-test failed: {message}")
            }),
        },
    }
}
