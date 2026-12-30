//! The runner, record and replay, and the HTTP client, without the network.

use ebb_tools::http::{LiveContext, Request, Response, Transport, Wire};
use ebb_tools::importers::checkpoint::Checkpoint;
use ebb_tools::importers::{Context, FetchOptions, Redirect};
use ebb_tools::recording::{self, Recorder, Replay, no_claim_pointers};
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::{Arc, Mutex};

fn root() -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR")).join("../..")
}

fn scratch(name: &str) -> PathBuf {
    let path = Path::new(env!("CARGO_TARGET_TMPDIR")).join(name);
    let _ = std::fs::remove_dir_all(&path);
    std::fs::create_dir_all(&path).unwrap();
    path
}

/// The fixtures are what `node dist/tools/importers/run.js nodejs-schedule` writes for the recording.
#[test]
fn replays_to_the_same_drafts_as_typescript() {
    let directory = scratch("replay");
    let replay = |now: Option<&str>, out: &str| {
        let mut command = Command::new(env!("CARGO_BIN_EXE_ebb-tools"));
        command
            .args(["import", "nodejs-schedule", "--replay"])
            .arg(root().join("tests/importers/recordings/nodejs-schedule.json"))
            .arg("--out")
            .arg(directory.join(out))
            .arg("--summary")
            .arg(directory.join("summary.json"));
        if let Some(now) = now {
            command.args(["--now", now]);
        }
        assert!(command.status().unwrap().success());
        std::fs::read_to_string(directory.join(out)).unwrap()
    };
    let fixture = |name: &str| {
        std::fs::read_to_string(
            Path::new(env!("CARGO_MANIFEST_DIR"))
                .join("tests/fixtures")
                .join(name),
        )
        .unwrap()
        .replace("\r\n", "\n")
    };
    assert_eq!(
        replay(None, "a.json"),
        fixture("nodejs-schedule.drafts.json")
    );
    assert_eq!(
        std::fs::read_to_string(directory.join("summary.json")).unwrap(),
        fixture("nodejs-schedule.summary.json")
    );
    assert_eq!(
        replay(Some("2028-02-29"), "b.json"),
        fixture("nodejs-schedule.2028-02-29.json")
    );
}

/// Answers from a list, and remembers what was asked.
#[derive(Clone, Default)]
struct Script(Arc<Mutex<(Vec<Response>, Vec<Request>)>>);

impl Wire for Script {
    fn send(&self, request: &Request) -> Result<Response, String> {
        let mut state = self.0.lock().unwrap();
        state.1.push(request.clone());
        if state.0.is_empty() {
            return Err("offline".to_owned());
        }
        Ok(state.0.remove(0))
    }
}

fn response(status: u16, headers: &[(&str, &str)], body: &str) -> Response {
    Response {
        status,
        headers: headers
            .iter()
            .map(|(name, value)| (name.to_string(), value.to_string()))
            .collect(),
        body: body.as_bytes().to_vec(),
        url: String::new(),
    }
}

fn scripted(responses: Vec<Response>) -> (Script, Transport) {
    let script = Script::default();
    script.0.lock().unwrap().0 = responses;
    let mut transport = Transport::new(script.clone());
    transport.wait = |_| {};
    (script, transport)
}

#[test]
fn retries_then_revalidates_and_keeps_the_token_on_github() {
    let (script, transport) = scripted(vec![
        response(503, &[], ""),
        response(200, &[("etag", "\"a\"")], "first"),
        response(304, &[], ""),
        response(301, &[("location", "/repositories/1")], ""),
        response(200, &[], "moved"),
        response(301, &[("location", "https://elsewhere.example/")], ""),
    ]);
    let context = LiveContext::new(&transport, chrono::Utc::now(), Some("secret".to_owned()));
    let url = "https://api.github.com/repos/a/b";
    let plain = FetchOptions::default();
    assert_eq!(context.fetch_text(url, &plain).unwrap(), "first");
    assert_eq!(context.fetch_text(url, &plain).unwrap(), "first");
    let same_origin = FetchOptions {
        redirect: Some(Redirect::SameOrigin),
        ..FetchOptions::default()
    };
    assert_eq!(context.fetch_text(url, &same_origin).unwrap(), "moved");
    assert_eq!(
        context.fetch_text(url, &same_origin).unwrap_err().0,
        format!("GET {url} failed: HTTP 301")
    );
    let sent = &script.0.lock().unwrap().1;
    let header = |index: usize, name: &str| {
        sent[index]
            .headers
            .iter()
            .find(|(key, _)| key == name)
            .map(|(_, value)| value.clone())
    };
    assert_eq!(header(0, "authorization"), None);
    assert_eq!(header(2, "if-none-match").as_deref(), Some("\"a\""));
    assert_eq!(header(3, "authorization").as_deref(), Some("Bearer secret"));
    assert_eq!(sent[4].url, "https://api.github.com/repositories/1");
}

#[test]
fn stops_at_the_request_cap() {
    let (_, mut transport) = scripted(vec![response(200, &[], "one")]);
    transport.cap = 1;
    let context = LiveContext::new(&transport, chrono::Utc::now(), None);
    let options = FetchOptions::default();
    context.fetch_text("https://a.example/1", &options).unwrap();
    assert_eq!(
        context
            .fetch_text("https://a.example/2", &options)
            .unwrap_err()
            .0,
        "Registry scan paused: request cap (1) reached."
    );
}

#[test]
fn records_redacts_replays_and_resumes() {
    let directory = scratch("record");
    let token = format!("ghp_{}", "a".repeat(36));
    let (_, transport) = scripted(vec![
        response(200, &[], &format!("key {token}")),
        response(404, &[], ""),
    ]);
    let live = LiveContext::new(&transport, "2026-01-02T03:04:05Z".parse().unwrap(), None);
    let checkpoint = Checkpoint::new(&live, &directory.join("scan"), "key", 2).unwrap();
    let recorder = Recorder::new(&checkpoint, no_claim_pointers);
    let found = "https://a.example/x?token=hunter2";
    let missing = "https://a.example/missing";
    let options = FetchOptions::default();
    recorder.fetch_text(found, &options).unwrap();
    recorder.fetch_text(missing, &options).unwrap_err();
    // A resumed scan reads the same answers without the network.
    assert!(
        checkpoint
            .fetch_text(found, &options)
            .unwrap()
            .contains(&token)
    );

    let path = directory.join("recording.json");
    for stream in [false, true] {
        recording::write(&path, &recorder.recording("x"), no_claim_pointers, stream).unwrap();
        let text = std::fs::read_to_string(&path).unwrap();
        assert!(!text.contains(&token) && !text.contains("hunter2"));
        let replay = Replay::new(recording::read(&path).unwrap(), None).unwrap();
        let redacted = "https://a.example/x?token=[REDACTED]";
        assert_eq!(
            replay.fetch_text(redacted, &options).unwrap(),
            "key [REDACTED]"
        );
        assert_eq!(replay.unused(), [missing]);
        assert!(
            replay
                .fetch_text(missing, &options)
                .unwrap_err()
                .0
                .contains("HTTP 404")
        );
    }
}
