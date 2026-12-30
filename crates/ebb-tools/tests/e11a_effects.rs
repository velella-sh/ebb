//! The ported tests that need a server, a fake or the repository itself.

use chrono::{DateTime, Utc};
use ebb_tools::coverage::runtimes::check_runtime_coverage;
use ebb_tools::docs::markdown::{check_internal_links, get_markdown_files};
use ebb_tools::http::{Request, Response, Wire};
use ebb_tools::release::signed::{SiteReleaseInput, read_site_registries, read_site_release_log};
use ebb_tools::rules::rule_cases::check_cases;
use ebb_tools::sources::check_sources::*;
use serde_json::{Value, json};
use std::io::{BufRead, BufReader, Write};
use std::net::TcpListener;
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::sync::atomic::{AtomicU32, Ordering};
use std::time::Duration;

fn root() -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR")).join("../..")
}

/// Serves the pages of `check-sources.test.ts` until the test process ends.
fn server() -> String {
    let listener = TcpListener::bind("127.0.0.1:0").unwrap();
    let base = format!("http://{}", listener.local_addr().unwrap());
    std::thread::spawn(move || {
        let flaky = AtomicU32::new(0);
        let limited = AtomicU32::new(0);
        let mut waiting = Vec::new();
        for stream in listener.incoming() {
            let mut stream = stream.unwrap();
            let mut reader = BufReader::new(stream.try_clone().unwrap());
            let mut first = String::new();
            reader.read_line(&mut first).unwrap();
            let mut line = String::new();
            while reader.read_line(&mut line).unwrap() > 2 {
                line.clear();
            }
            let (status, header, body) = match first.split(' ').nth(1).unwrap_or("/") {
                "/page" => (
                    200,
                    "",
                    "<html><head><title>\n  Hello &amp;\n  World </title></head><body>x</body></html>",
                ),
                "/redirect" => (302, "location: /page\r\n", ""),
                "/missing" => (404, "", "<title>Gone</title>"),
                "/flaky" => (
                    if flaky.fetch_add(1, Ordering::SeqCst) == 0 {
                        500
                    } else {
                        200
                    },
                    "",
                    "<title>Recovered</title>",
                ),
                "/limited" if limited.fetch_add(1, Ordering::SeqCst) == 0 => {
                    (429, "retry-after: 2\r\n", "Rate limited")
                }
                "/limited" => (200, "", "<title>Success</title><body>Success</body>"),
                "/plain" => (200, "", "{\"a\":1}"),
                // Never answered.
                "/slow" => {
                    waiting.push(stream);
                    continue;
                }
                _ => (400, "", ""),
            };
            let _ = write!(
                stream,
                "HTTP/1.1 {status} x\r\n{header}content-length: {}\r\nconnection: close\r\n\r\n{body}",
                body.len()
            );
        }
    });
    base
}

#[test]
fn follows_redirects_reads_titles_retries_and_reports_failures() {
    let base = server();
    let waits = Mutex::new(Vec::new());
    let sleep = |wait: Duration| waits.lock().unwrap().push(wait.as_millis());
    let fetch = Fetch {
        sleep: &sleep,
        ..Fetch::default()
    };
    let read = |path: &str| fetch_observation(&format!("{base}{path}"), &fetch).unwrap();
    for (path, status, ends, title) in [
        ("/page", 200, "/page", "Hello &amp; World"),
        ("/redirect", 200, "/page", "Hello &amp; World"),
        ("/missing", 404, "/missing", "Gone"),
    ] {
        let found = read(path);
        assert_eq!(found.status, Some(status), "{path}");
        assert_eq!(found.final_url, Some(format!("{base}{ends}")));
        assert_eq!(found.title.as_deref(), Some(title));
    }
    assert_eq!(read("/flaky").title.as_deref(), Some("Recovered"));
    assert_eq!(read("/plain").title, None);
    let short = Fetch {
        timeout: Duration::from_millis(150),
        sleep: &sleep,
        ..Fetch::default()
    };
    let slow = fetch_observation(&format!("{base}/slow"), &short).unwrap();
    assert_eq!(slow.status, None);
    assert_eq!(
        slow.error.as_deref(),
        Some("Source request timed out after 150 ms")
    );
    let refused = fetch_observation("http://127.0.0.1:1/", &short).unwrap();
    assert_eq!(refused.status, None);

    waits.lock().unwrap().clear();
    let patient = Fetch {
        max_retries: 3,
        sleep: &sleep,
        include_snippet: true,
        ..Fetch::default()
    };
    let limited = fetch_observation(&format!("{base}/limited"), &patient).unwrap();
    assert_eq!(limited.status, Some(200));
    assert_eq!(limited.title.as_deref(), Some("Success"));
    assert_eq!(*waits.lock().unwrap(), [2000]);
}

struct Answers(u16, String);

impl Wire for Answers {
    fn send(&self, _: &Request) -> Result<Response, String> {
        Ok(Response {
            status: self.0,
            body: self.1.clone().into_bytes(),
            ..Response::default()
        })
    }
}

#[test]
fn reads_the_internet_archive_through_curl_with_more_patient_retries() {
    let address = "https://web.archive.org/web/20261031163015/https://example.com/a";
    let calls = AtomicU32::new(0);
    let waits = Mutex::new(Vec::new());
    let sleep = |wait: Duration| waits.lock().unwrap().push(wait.as_millis());
    let curl = |target: &str, _: Duration, _: usize| {
        let done = calls.fetch_add(1, Ordering::SeqCst) == 4;
        Ok(CurlResponse {
            status: if done { 200 } else { 429 },
            final_url: target.to_owned(),
            body: if done {
                "<title>Capture</title>"
            } else {
                "busy"
            }
            .to_owned(),
        })
    };
    let wire = Answers(429, "busy".to_owned());
    let fetch = Fetch {
        sleep: &sleep,
        curl: &curl,
        wire: &wire,
        include_snippet: true,
        ..Fetch::default()
    };
    let found = fetch_observation(address, &fetch).unwrap();
    assert_eq!(found.status, Some(200));
    assert_eq!(found.title.as_deref(), Some("Capture"));
    assert_eq!(calls.load(Ordering::SeqCst), 5);
    assert_eq!(*waits.lock().unwrap(), [3000, 6000, 12_000, 24_000]);
    let busy = fetch_observation("https://example.com/a", &fetch).unwrap();
    assert_eq!(busy.status, Some(429));
}

#[test]
fn reads_a_github_blob_through_the_api() {
    let wire = Answers(
        200,
        json!({ "encoding": "base64", "content": "bmFtZTogQ2hlY2tvdXQK" }).to_string(),
    );
    let found = fetch_git_hub_file_via_api(
        "https://github.com/actions/checkout/blob/v4/action.yml",
        None,
        &wire,
        Duration::from_secs(1),
    )
    .unwrap();
    assert_eq!(found.status, Some(200));
    assert_eq!(found.title.as_deref(), Some("actions/checkout: action.yml"));
    assert_eq!(found.content_snippet.as_deref(), Some("name: Checkout\n"));
}

#[derive(Default)]
struct Tracker {
    existing: Vec<IssueRecord>,
    created: Mutex<u32>,
}

impl IssueRunner for Tracker {
    fn list_existing(&self, _: Option<&str>) -> ebb_tools::Result<Vec<IssueRecord>> {
        Ok(self.existing.clone())
    }
    fn create_issue(&self, _: &DeadSourceIssue, _: Option<&str>) -> ebb_tools::Result<u64> {
        *self.created.lock().unwrap() += 1;
        Ok(42)
    }
    fn updates(&self) -> bool {
        false
    }
    fn update_issue(&self, _: u64, _: &str, _: Option<&str>) -> ebb_tools::Result<()> {
        unreachable!()
    }
    fn closes(&self) -> bool {
        false
    }
    fn close_issue(&self, _: u64, _: &str, _: Option<&str>) -> ebb_tools::Result<()> {
        unreachable!()
    }
}

fn unreachable_report(address: &str) -> Value {
    json!({ "unreachable": [{ "url": address, "reason": "HTTP 404", "ruleIds": ["npm.package.foo.deprecated"] }] })
}

#[test]
fn dead_source_issues_are_deduplicated_and_wait_for_a_second_failure() {
    let address = "https://example.com/dead";
    let report = unreachable_report(address);
    let body = render_dead_source_issue(&report["unreachable"][0]).body;
    let tracked = Tracker {
        existing: vec![IssueRecord {
            title: "Existing".to_owned(),
            body,
            state: Some("OPEN".to_owned()),
            number: None,
        }],
        ..Tracker::default()
    };
    let result = open_dead_source_issues(&report, &tracked, IssueOptions::default()).unwrap();
    assert_eq!((result.opened.len(), result.skipped.len()), (0, 1));

    let empty = Tracker::default();
    let result = open_dead_source_issues(&report, &empty, IssueOptions::default()).unwrap();
    assert_eq!(result.opened[0].url, address);
    assert_eq!(*empty.created.lock().unwrap(), 1);

    let mut lock = json!({ "sources": { address: { "finalUrl": address, "title": "Test" } } });
    for (now, opened) in [
        ("2026-11-27T10:00:00Z", 0),
        ("2026-11-27T22:00:00Z", 0),
        ("2026-11-28T11:00:00Z", 1),
    ] {
        let options = IssueOptions {
            lock: Some(&mut lock),
            now: now.parse::<DateTime<Utc>>().unwrap(),
            dry_run: true,
            ..IssueOptions::default()
        };
        let result = open_dead_source_issues(&report, &empty, options).unwrap();
        assert_eq!(result.opened.len(), opened, "{now}");
    }
    assert!(lock["sources"][address]["firstFailedAt"].is_string());
}

#[test]
fn a_site_release_needs_its_digest_and_signature() {
    let directory = Path::new(env!("CARGO_TARGET_TMPDIR")).join("site-release");
    std::fs::create_dir_all(&directory).unwrap();
    let (bundle, signature) = (directory.join("bundle.json"), directory.join("bundle.sig"));
    std::fs::write(&bundle, r#"{"not":"a bundle"}"#).unwrap();
    std::fs::write(&signature, "{}").unwrap();
    let read = |sha256: &str| {
        read_site_registries(&SiteReleaseInput {
            bundle_path: &bundle,
            signature_path: &signature,
            version: "2026.12.1",
            sha256,
        })
        .unwrap_err()
        .0
    };
    let zeros = "0".repeat(64);
    assert!(read(&zeros).starts_with(&format!(
        "Site data release SHA-256 mismatch: expected {zeros}"
    )));
    assert!(read("ABC").contains("SHA-256 mismatch"));
    let digest = ebb_tools::recording::sha256(br#"{"not":"a bundle"}"#);
    assert!(!read(&digest).contains("mismatch"));
}

#[test]
fn the_signed_release_log_is_verified_and_must_name_the_bundle() {
    let fixtures = root().join("conformance/fixtures/distribution");
    let text = std::fs::read_to_string(fixtures.join("release-log.jsonl")).unwrap();
    let last: Value = serde_json::from_str(text.lines().last().unwrap()).unwrap();
    let version = last["version"].as_str().unwrap();
    let digest = last["bundleSha256"]
        .as_str()
        .unwrap()
        .trim_start_matches("sha256:");
    let bundle = fixtures.join("bundle.json");
    let entries = read_site_release_log(&bundle, version, digest).unwrap();
    assert_eq!(entries.last(), Some(&last));
    assert_eq!(
        read_site_release_log(&bundle, "2000.1.1", digest)
            .unwrap_err()
            .0,
        "Signed release log does not match site bundle 2000.1.1."
    );
}

#[test]
fn the_repository_passes_its_own_checks() {
    let root = root().canonicalize().unwrap();
    let cases = check_cases(&root, None).unwrap();
    assert!(cases.checked > 7000 && cases.failures.is_empty());
    assert!(check_runtime_coverage(&root).unwrap().complete);
    // Windows paths are not what the link check reads.
    if cfg!(unix) {
        let text = root.to_string_lossy();
        let mut files = vec![format!("{text}/README.md")];
        files.extend(get_markdown_files(&format!("{text}/docs")).unwrap());
        assert_eq!(check_internal_links(&files, &text).unwrap(), []);
    }
}
