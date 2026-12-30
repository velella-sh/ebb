//! Ported from `src/mcp/transport.ts`: one JSON-RPC message per line.

use std::io::{self, BufRead, Write};

use serde_json::json;

use super::server::McpServer;
use crate::purl::js_trim;
use crate::validate::js::{parse, stringify};

/// Answers each message of `input` on `output` until the input ends. Replies keep the order of the requests.
pub fn listen_stdio(
    server: &mut McpServer,
    mut input: impl BufRead,
    mut output: impl Write,
) -> io::Result<()> {
    let mut chunk = Vec::new();
    // shortcut: a message ended by a lone `\r` waits for the next `\n`; split on the fly if a client sends that.
    while input.read_until(b'\n', &mut chunk)? > 0 {
        let text = String::from_utf8_lossy(&chunk);
        // The line endings of Node's readline.
        for line in text.split(['\n', '\r']) {
            let line = js_trim(line);
            if line.is_empty() {
                continue;
            }
            let reply = match parse(line) {
                Ok(message) => server.handle_message(&message),
                Err(_) => Some(json!({
                    "jsonrpc": "2.0",
                    "id": null,
                    "error": { "code": -32700, "message": "Parse error: invalid JSON" },
                })),
            };
            if let Some(reply) = reply {
                writeln!(output, "{}", stringify(&reply, 0))?;
                output.flush()?;
            }
        }
        chunk.clear();
    }
    Ok(())
}
