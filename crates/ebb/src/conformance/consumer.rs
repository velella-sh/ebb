//! Ported from `src/conformance/consumer.ts`.

use std::io::{BufRead, BufReader, Write};
use std::process::{Command, Stdio};
use std::sync::mpsc;
use std::time::Duration;

use serde::Serialize;
use serde_json::Value;

use crate::errors::{EbbError, EbbErrorCode};
use crate::validate::js;

/// Field order is the order TypeScript serializes.
#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct VectorResult {
    pub id: String,
    pub status: &'static str,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub reason: Option<String>,
}

#[derive(Default)]
pub struct ConsumerOptions {
    pub timeout_ms: Option<u64>,
    pub schemes: Option<Vec<String>>,
    pub profiles: Option<Vec<String>>,
}

/// Sends each vector to `command` as one line and compares its one-line reply.
pub fn run_consumer(
    command: &[String],
    vectors: &[Value],
    options: &ConsumerOptions,
) -> Result<Vec<VectorResult>, EbbError> {
    let empty = || EbbError::plain(EbbErrorCode::Internal, "no consumer command");
    let (program, args) = command.split_first().ok_or_else(empty)?;
    let spawned = Command::new(program)
        .args(args)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .spawn();
    let (sender, replies) = mpsc::channel::<String>();
    let (mut child, mut stdin, mut fatal) = match spawned {
        Ok(mut child) => {
            let stdout = child.stdout.take();
            std::thread::spawn(move || {
                let Some(stdout) = stdout else {
                    return;
                };
                for line in BufReader::new(stdout).lines().map_while(Result::ok) {
                    if sender.send(line).is_err() {
                        break;
                    }
                }
            });
            let stdin = child.stdin.take();
            (Some(child), stdin, None)
        }
        Err(error) => (
            None,
            None,
            Some(format!("spawn {program} {}", error.kind())),
        ),
    };
    let timeout = options.timeout_ms.unwrap_or(5000);
    let mut results = Vec::new();
    for vector in vectors {
        let id = vector["id"].as_str().unwrap_or_default().to_owned();
        let missing = |key: &str, known: &Option<Vec<String>>| {
            let known = known.as_ref()?;
            vector[key]
                .as_array()?
                .iter()
                .filter_map(Value::as_str)
                .find(|tag| !known.iter().any(|item| item == tag))
        };
        if let Some(unsupported) =
            missing("schemes", &options.schemes).or_else(|| missing("profiles", &options.profiles))
        {
            results.push(VectorResult {
                id,
                status: "skipped",
                reason: Some(format!("unavailable: {unsupported}")),
            });
            continue;
        }
        if fatal.is_none() {
            if replies.try_recv().is_ok() {
                fatal = Some("consumer emitted an unsolicited line".to_owned());
            } else if let Some(stdin) = &mut stdin {
                let mut request = vector.as_object().cloned().unwrap_or_default();
                request.shift_remove("expected");
                let line = js::stringify(&request.into(), 0) + "\n";
                if let Err(error) = stdin.write_all(line.as_bytes()) {
                    fatal = Some(error.to_string());
                }
            }
        }
        if fatal.is_none() {
            match replies.recv_timeout(Duration::from_millis(timeout)) {
                Ok(answer) => {
                    let reason = match js::parse(&answer) {
                        Ok(found) if found == vector["expected"] => None,
                        Ok(_) => Some(format!(
                            "expected {}, got {answer}",
                            js::stringify(&vector["expected"], 0)
                        )),
                        Err(_) => Some("consumer returned invalid JSON".to_owned()),
                    };
                    results.push(VectorResult {
                        id,
                        status: if reason.is_none() { "pass" } else { "fail" },
                        reason,
                    });
                    continue;
                }
                Err(mpsc::RecvTimeoutError::Timeout) => {
                    fatal = Some(format!("no reply within {timeout} ms"));
                }
                Err(mpsc::RecvTimeoutError::Disconnected) => {
                    let status = child.as_mut().and_then(|child| child.wait().ok());
                    let code = status
                        .and_then(|status| status.code())
                        .map_or_else(|| "signal".to_owned(), |code| code.to_string());
                    fatal = Some(format!("consumer exited before replying ({code})"));
                }
            }
        }
        results.push(VectorResult {
            id,
            status: "fail",
            reason: fatal.clone(),
        });
    }
    drop(stdin);
    if let Some(child) = &mut child {
        let _ = child.kill();
        let _ = child.wait();
    }
    Ok(results)
}
