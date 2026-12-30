//! Ported from `src/cli/mcp-config.ts`.

use serde_json::{Value, json};

use crate::errors::{EbbError, EbbErrorCode};

pub const MCP_PRINT_CONFIG_AGENTS: [&str; 7] = [
    "claude-code",
    "cursor",
    "codex",
    "gemini",
    "vscode",
    "windsurf",
    "zed",
];

/// The agent's own snippet that runs `npx -y @velella/ebb mcp`, after the path to paste it in.
/// No user config file is written.
pub fn print_mcp_config(agent: &str) -> Result<String, EbbError> {
    let pretty = |value: Value| format!("{value:#}\n");
    let server = || json!({ "command": "npx", "args": ["-y", "@velella/ebb", "mcp"] });
    let servers = || pretty(json!({ "mcpServers": { "ebb": server() } }));
    let cli = |name: &str| format!("{name} mcp add ebb -- npx -y @velella/ebb mcp\n");
    let (path, snippet) = match agent {
        "claude-code" => ("claude CLI (`claude mcp add`)", cli("claude")),
        "gemini" => ("gemini CLI (`gemini mcp add`)", cli("gemini")),
        "cursor" => (
            "~/.cursor/mcp.json (or project .cursor/mcp.json)",
            servers(),
        ),
        "codex" => (
            "~/.codex/config.toml",
            "[mcp_servers.ebb]\ncommand = \"npx\"\nargs = [\"-y\",\"@velella/ebb\",\"mcp\"]\n"
                .to_owned(),
        ),
        "vscode" => (
            ".vscode/mcp.json",
            pretty(json!({ "servers": { "ebb": server() } })),
        ),
        "windsurf" => ("~/.codeium/windsurf/mcp_config.json", servers()),
        // Zed settings use flat command and args (https://zed.dev/docs/ai/mcp).
        "zed" => {
            let mut server = server();
            server["env"] = json!({});
            (
                "Zed settings.json (`context_servers`; open via `zed: open settings file`)",
                pretty(json!({ "context_servers": { "ebb": server } })),
            )
        }
        _ => {
            let expected = MCP_PRINT_CONFIG_AGENTS.join(", ");
            return Err(EbbError::new(
                EbbErrorCode::Internal,
                format!("Unsupported agent \"{agent}\". Expected one of: {expected}."),
            ));
        }
    };
    Ok(format!("Path: {path}\n{snippet}"))
}
