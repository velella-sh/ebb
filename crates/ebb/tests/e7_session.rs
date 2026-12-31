//! Replays a stdio session recorded from the TypeScript server (`rust/record-e7.mjs`) and checks the definitions
//! against `api/mcp.contract.json`. `EBB_E7_CASES` names a recording over the bundled data, compared exactly.

use std::path::Path;
use std::sync::Arc;

use regex::Regex;
use serde_json::{Value, json};
use velella_ebb::data::load::set_data_loader;
use velella_ebb::data::loader::DataLoader;
use velella_ebb::errors::{EbbError, EbbErrorCode};
use velella_ebb::mcp::resources::cutoff_data::cutoff_data;
use velella_ebb::mcp::self_test::run_mcp_self_test;
use velella_ebb::mcp::server::McpServer;
use velella_ebb::mcp::transport::listen_stdio;

struct Documents(serde_json::Map<String, Value>);

impl DataLoader for Documents {
    fn read(&self, path: &str) -> Result<Arc<Value>, EbbError> {
        self.0
            .get(path)
            .cloned()
            .map(Arc::new)
            .ok_or_else(|| EbbError::plain(EbbErrorCode::Internal, format!("no {path}")))
    }
}

/// Replaces what follows a release, the signed data or the clock, so the committed session does not age.
fn normalize(request: &str, reply: &str, day: &str) -> String {
    let mut out = reply.to_owned();
    let mut replace = |pattern: &str, with: &str| {
        out = Regex::new(pattern)
            .unwrap()
            .replace_all(&out, with)
            .into_owned();
    };
    // Escaped quotes too: the text of a result is JSON inside JSON.
    replace(
        r#"(dataVersion|version\\?": ?\\?"ebb|serverInfo.*?version)(\\?": ?\\?")\d+\.\d+\.\d+"#,
        "$1$2<version>",
    );
    // E4 words a file error as Rust does, not as Node does.
    replace(
        r"ENOENT: no such file or directory, open 'missing\.json'|(No such file or directory|The system cannot find the file specified\.) \(os error 2\)",
        "<no file>",
    );
    replace(r"knows \d+ rules", "knows <n> rules");
    replace(r#"(ecosystemRules\\?": ?)\d+"#, "$1<n>");
    replace(r"Ebb [Ll]ifecycle [Dd]ata \(\d[^)]*\)", "<data>");
    if request.contains("ebb://cutoff/") {
        replace(r#""text":".*"}]}}"#, r#""text":"<digest>"}]}}"#);
    }
    // Only where a reply states the run date, so a rule's own date never matches.
    replace(&format!(r#"(asOf\\*": ?\\*"|as of ){day}"#), "$1<today>");
    if !request.contains("as_of") && !request.contains("asOf") && !request.contains("\"to\":") {
        replace(r#"(daysLeft\\?": ?)-?\d+"#, "$1<days>");
    }
    out
}

fn without_descriptions(schema: &Value) -> Value {
    let Some(object) = schema.as_object() else {
        return schema.clone();
    };
    let each = |value: &Value| without_descriptions(value);
    object
        .iter()
        .filter(|(key, _)| *key != "description")
        .map(|(key, value)| {
            let value = match key.as_str() {
                "properties" => value
                    .as_object()
                    .unwrap()
                    .iter()
                    .map(|(name, child)| (name.clone(), each(child)))
                    .collect(),
                "items" | "additionalProperties" => each(value),
                "oneOf" => value.as_array().unwrap().iter().map(each).collect(),
                _ => value.clone(),
            };
            (key.clone(), value)
        })
        .collect()
}

fn ask(server: &mut McpServer, method: &str) -> Value {
    let reply = server.handle_message(&json!({ "jsonrpc": "2.0", "id": 1, "method": method }));
    reply.unwrap()["result"].clone()
}

#[test]
fn definitions_match_the_contract() {
    let path = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../api/mcp.contract.json");
    // Absent from a packaged crate.
    let Ok(text) = std::fs::read_to_string(path) else {
        return;
    };
    let contract: Value = serde_json::from_str(&text).unwrap();
    let mut server = McpServer::default();
    let tools = ask(&mut server, "tools/list")["tools"].clone();
    let tools = tools.as_array().unwrap();
    assert_eq!(tools.len(), contract["tools"].as_object().unwrap().len());
    for tool in tools {
        let expected = &contract["tools"][tool["name"].as_str().unwrap()];
        for schema in ["inputSchema", "outputSchema"] {
            assert_eq!(without_descriptions(&tool[schema]), expected[schema]);
        }
    }
    let resources = ask(&mut server, "resources/list")["resources"].clone();
    let resources = resources.as_array().unwrap();
    let expected = contract["resources"].as_object().unwrap();
    assert_eq!(resources.len(), expected.len());
    for resource in resources {
        let found = &expected[resource["uri"].as_str().unwrap()];
        assert_eq!(resource["name"], found["name"]);
        assert_eq!(resource["mimeType"], found["mimeType"]);
    }
    assert_eq!(cutoff_data().len() + 1, expected.len());
}

#[test]
fn replays_the_recorded_session() {
    let given = std::env::var_os("EBB_E7_CASES");
    let exact = given.is_some();
    let path = given.map_or_else(
        || Path::new(env!("CARGO_MANIFEST_DIR")).join("tests/fixtures/e7.jsonl"),
        Into::into,
    );
    let text = std::fs::read_to_string(path).unwrap();
    let mut lines = text.lines();
    let header: Value = serde_json::from_str(lines.next().unwrap()).unwrap();
    let work = std::env::temp_dir().join(format!("ebb-e7-{}", std::process::id()));
    std::fs::create_dir_all(&work).unwrap();
    for (name, text) in header["files"].as_object().unwrap() {
        std::fs::write(work.join(name), text.as_str().unwrap()).unwrap();
    }
    for (name, hex) in header["binary"].as_object().unwrap() {
        let bytes: Vec<u8> = hex
            .as_str()
            .unwrap()
            .as_bytes()
            .chunks(2)
            .map(|pair| u8::from_str_radix(std::str::from_utf8(pair).unwrap(), 16).unwrap())
            .collect();
        std::fs::write(work.join(name), bytes).unwrap();
    }
    std::env::set_current_dir(&work).unwrap();
    if let Some(fixtures) = header["fixtures"].as_object() {
        set_data_loader(Arc::new(Documents(fixtures.clone())));
    }

    // The run date of each side: the recording's for TypeScript, this one's for Rust.
    let recorded = header["recordedOn"].as_str().unwrap_or_default();
    let today = chrono::Utc::now().format("%Y-%m-%d").to_string();

    let mut server = McpServer::default();
    let mut failures = Vec::new();
    for line in lines {
        let (request, expected): (String, Vec<String>) = serde_json::from_str(line).unwrap();
        let mut output = Vec::new();
        listen_stdio(&mut server, format!("{request}\n").as_bytes(), &mut output).unwrap();
        let found: Vec<String> = String::from_utf8(output)
            .unwrap()
            .split_terminator('\n')
            .map(str::to_owned)
            .collect();
        let shown = |replies: &[String], day: &str| -> Vec<String> {
            replies
                .iter()
                .map(|reply| {
                    if exact {
                        reply.clone()
                    } else {
                        normalize(&request, reply, day)
                    }
                })
                .collect()
        };
        let (expected, found) = (shown(&expected, recorded), shown(&found, &today));
        if expected != found {
            let (a, b) = (expected.join("\n"), found.join("\n"));
            let at = a.bytes().zip(b.bytes()).take_while(|(a, b)| a == b).count();
            let near = |text: &str| {
                String::from_utf8_lossy(
                    &text.as_bytes()[at.saturating_sub(120)..text.len().min(at + 160)],
                )
                .into_owned()
            };
            failures.push(format!(
                "{request}\n  ts:   {}\n  rust: {}",
                near(&a),
                near(&b)
            ));
        }
    }
    let _ = std::fs::remove_dir_all(&work);
    assert!(
        failures.is_empty(),
        "{} requests differ:\n{}",
        failures.len(),
        failures
            .iter()
            .take(12)
            .cloned()
            .collect::<Vec<_>>()
            .join("\n")
    );
}

#[test]
fn self_test_checks_a_known_package() {
    let result = run_mcp_self_test();
    assert!(result.ok, "{:?}", result.error);
    assert!(result.line.starts_with("ebb mcp self-test ok"));
}
