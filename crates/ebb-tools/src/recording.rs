//! Record and replay of network responses. Ported from `tools/importers/recording.ts`.

use crate::importers::{Context, FetchOptions};
use crate::{Error, Result, output};
use chrono::{DateTime, Utc};
use indexmap::IndexMap;
use regex::Regex;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use sha2::{Digest, Sha256};
use std::collections::HashSet;
use std::path::Path;
use std::sync::{LazyLock, Mutex};

const SCHEMA: &str = "ebb.importer-recording.v1";

pub fn sha256(bytes: &[u8]) -> String {
    Sha256::digest(bytes)
        .iter()
        .map(|byte| format!("{byte:02x}"))
        .collect()
}

/// JSON pointers to the lifecycle flags in a response. The evidence gates (E11b) supply the reader.
pub type ClaimPointers = fn(url: &str, body: &str) -> Vec<String>;

pub fn no_claim_pointers(_url: &str, _body: &str) -> Vec<String> {
    Vec::new()
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RecordedResponse {
    pub url: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub accept: Option<String>,
    /// Two POSTs to one URL stay distinct.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub request_body: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub body: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub sha256: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub claim_pointers: Option<Vec<String>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Recording {
    pub schema_version: String,
    pub importer: String,
    /// Replays use it as the run date.
    pub recorded_at: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub synthetic: Option<bool>,
    pub responses: Vec<RecordedResponse>,
}

type Key = (String, Option<String>, Option<String>);

fn key_of(url: &str, accept: Option<&str>, request_body: Option<&str>) -> Key {
    let accept = accept.filter(|accept| !accept.is_empty());
    (
        url.to_owned(),
        accept.map(str::to_owned),
        request_body.map(str::to_owned),
    )
}

/// Remembers every response, failures included, so a run can be saved.
pub struct Recorder<'a> {
    inner: &'a dyn Context,
    claims: ClaimPointers,
    responses: Mutex<IndexMap<Key, RecordedResponse>>,
}

impl<'a> Recorder<'a> {
    pub fn new(inner: &'a dyn Context, claims: ClaimPointers) -> Self {
        Self {
            inner,
            claims,
            responses: Mutex::default(),
        }
    }

    pub fn recording(&self, importer: &str) -> Recording {
        let responses = self.responses.lock().unwrap_or_else(|p| p.into_inner());
        Recording {
            schema_version: SCHEMA.to_owned(),
            importer: importer.to_owned(),
            recorded_at: crate::importers::iso_date(self.inner.now()),
            synthetic: None,
            responses: responses.values().cloned().collect(),
        }
    }
}

impl Context for Recorder<'_> {
    fn now(&self) -> DateTime<Utc> {
        self.inner.now()
    }

    fn fetch_text(&self, url: &str, options: &FetchOptions) -> Result<String> {
        let result = self.inner.fetch_text(url, options);
        let mut response = RecordedResponse {
            url: url.to_owned(),
            accept: options.accept.clone().filter(|a| !a.is_empty()),
            request_body: options.body.clone(),
            body: None,
            sha256: None,
            claim_pointers: None,
            error: None,
        };
        match &result {
            Ok(body) => add_evidence(&mut response, body.clone(), self.claims),
            Err(error) => response.error = Some(error.0.clone()),
        }
        let key = key_of(url, options.accept.as_deref(), options.body.as_deref());
        self.responses
            .lock()
            .unwrap_or_else(|p| p.into_inner())
            .insert(key, response);
        result
    }
}

fn add_evidence(response: &mut RecordedResponse, body: String, claims: ClaimPointers) {
    let pointers = claims(&response.url, &body);
    response.sha256 = Some(sha256(body.as_bytes()));
    response.claim_pointers = (!pointers.is_empty()).then_some(pointers);
    response.body = Some(body);
}

/// Answers only from a recording, and knows which responses nothing asked for.
pub struct Replay {
    recording: Recording,
    now: DateTime<Utc>,
    used: Mutex<HashSet<Key>>,
}

impl Replay {
    pub fn new(recording: Recording, now: Option<DateTime<Utc>>) -> Result<Self> {
        let now = match now {
            Some(now) => now,
            None => crate::importers::noon(&recording.recorded_at)?,
        };
        Ok(Self {
            recording,
            now,
            used: Mutex::default(),
        })
    }

    pub fn unused(&self) -> Vec<&str> {
        let used = self.used.lock().unwrap_or_else(|p| p.into_inner());
        self.recording
            .responses
            .iter()
            .filter(|r| {
                !used.contains(&key_of(
                    &r.url,
                    r.accept.as_deref(),
                    r.request_body.as_deref(),
                ))
            })
            .map(|r| r.url.as_str())
            .collect()
    }
}

impl Context for Replay {
    fn now(&self) -> DateTime<Utc> {
        self.now
    }

    fn fetch_text(&self, url: &str, options: &FetchOptions) -> Result<String> {
        let key = key_of(url, options.accept.as_deref(), options.body.as_deref());
        // The last of two equal entries wins, as in a map built from the list.
        let found = self
            .recording
            .responses
            .iter()
            .rev()
            .find(|r| key_of(&r.url, r.accept.as_deref(), r.request_body.as_deref()) == key);
        let Some(response) = found else {
            let accept = key.1.as_ref().map(|accept| format!("Accept: {accept}"));
            let body = options.body.as_ref().map(|_| "POST body".to_owned());
            let hint = [accept, body].into_iter().flatten().collect::<Vec<_>>();
            let hint = if hint.is_empty() {
                String::new()
            } else {
                format!(" ({})", hint.join(", "))
            };
            return Err(Error(format!(
                "No recorded response for {url}{hint}. Record it with --record."
            )));
        };
        self.used
            .lock()
            .unwrap_or_else(|p| p.into_inner())
            .insert(key);
        match &response.error {
            Some(error) => Err(Error(error.clone())),
            None => Ok(response.body.clone().unwrap_or_default()),
        }
    }
}

pub fn validate(value: Value) -> Result<Recording> {
    let fail = |message: String| Err(Error(format!("Invalid recording: {message}")));
    let Some(object) = value.as_object() else {
        return fail("not an object".to_owned());
    };
    let text = |name: &str| object.get(name).and_then(Value::as_str);
    if text("schemaVersion") != Some(SCHEMA) {
        return fail(format!("schemaVersion must be \"{SCHEMA}\""));
    }
    if text("importer").is_none_or(str::is_empty) {
        return fail("importer is required".to_owned());
    }
    if !object
        .get("recordedAt")
        .is_some_and(velella_ebb::registry::is_iso_date)
    {
        return fail("recordedAt must be a date (YYYY-MM-DD)".to_owned());
    }
    let Some(responses) = object.get("responses").and_then(Value::as_array) else {
        return fail("responses must be a list".to_owned());
    };
    let mut seen = HashSet::new();
    for (index, response) in responses.iter().enumerate() {
        let field = |name: &str| response.get(name);
        let url = field("url").and_then(Value::as_str).unwrap_or_default();
        if !url.starts_with("http://") && !url.starts_with("https://") {
            return fail(format!("responses[{index}].url must be a URL"));
        }
        if field("requestBody").is_some_and(|body| !body.is_string()) {
            return fail(format!("responses[{index}].requestBody must be a string"));
        }
        if field("body").is_none() == field("error").is_none() {
            return fail(format!(
                "responses[{index}] needs exactly one of body or error"
            ));
        }
        if let Some(hash) = field("sha256")
            && field("body")
                .and_then(Value::as_str)
                .is_none_or(|body| hash.as_str() != Some(sha256(body.as_bytes()).as_str()))
        {
            return fail(format!("responses[{index}] has a mismatched SHA-256"));
        }
        if let Some(pointers) = field("claimPointers")
            && !pointers.as_array().is_some_and(|list| {
                list.iter()
                    .all(|p| p.as_str().is_some_and(|p| p.starts_with('/')))
            })
        {
            return fail(format!("responses[{index}] has invalid claim pointers"));
        }
        let text = |name: &str| field(name).and_then(Value::as_str);
        if !seen.insert(key_of(url, text("accept"), text("requestBody"))) {
            return fail(format!("responses[{index}] repeats {url}"));
        }
    }
    Ok(serde_json::from_value(value)?)
}

pub fn read(path: &Path) -> Result<Recording> {
    validate(serde_json::from_str(&std::fs::read_to_string(path)?)?)
}

/// Private keys, provider tokens, bearer headers and token-like query parameters.
static CREDENTIALS: LazyLock<Vec<(Regex, &str)>> = LazyLock::new(|| {
    [
        (
            r"-----BEGIN [A-Z ]*PRIVATE KEY-----(?s:.)*?-----END [A-Z ]*PRIVATE KEY-----",
            "[REDACTED]",
        ),
        (r"(?-u:\b)gh[pousr]_[A-Za-z0-9]{36,}(?-u:\b)", "[REDACTED]"),
        (
            r"(?-u:\b)github_pat_[A-Za-z0-9_]{22,}(?-u:\b)",
            "[REDACTED]",
        ),
        (r"(?-u:\b)AKIA[0-9A-Z]{16}(?-u:\b)", "[REDACTED]"),
        (r"(?-u:\b)npm_[A-Za-z0-9]{36}(?-u:\b)", "[REDACTED]"),
        (
            r"(?-u:\b)xox[abprs]-[A-Za-z0-9-]{10,}(?-u:\b)",
            "[REDACTED]",
        ),
        (
            r"(?i)(?-u:\b)Bearer\s+[A-Za-z0-9._~+/-]{16,}=*",
            "[REDACTED]",
        ),
        (
            r#"(?i)([?&](?:access_token|api[_-]?key|token|secret|password)=)[^&"\s]+"#,
            "${1}[REDACTED]",
        ),
    ]
    .into_iter()
    .map(|(pattern, replacement)| (Regex::new(pattern).expect("a valid pattern"), replacement))
    .collect()
});

pub fn redact(text: &str) -> String {
    CREDENTIALS
        .iter()
        .fold(text.to_owned(), |text, (pattern, replacement)| {
            pattern.replace_all(&text, *replacement).into_owned()
        })
}

/// Writes a recording with credential-shaped values redacted, so a committed one never holds any.
/// `stream` writes one response per line, for observations too large to read by eye.
pub fn write(
    path: &Path,
    recording: &Recording,
    claims: ClaimPointers,
    stream: bool,
) -> Result<()> {
    let mut clean = validate(serde_json::to_value(recording)?)?;
    for response in &mut clean.responses {
        response.url = redact(&response.url);
        response.request_body = response.request_body.as_deref().map(redact);
        response.error = response.error.as_deref().map(redact);
        response.sha256 = None;
        response.claim_pointers = None;
        if let Some(body) = response.body.take() {
            add_evidence(response, redact(&body), claims);
        }
    }
    if !stream {
        return output::write_file(path, output::json_text(&clean)?);
    }
    let mut text = "{\"responses\":[\n".to_owned();
    for (index, response) in clean.responses.iter().enumerate() {
        let comma = if index > 0 { "," } else { "" };
        text += &format!("{comma}{}\n", serde_json::to_string(response)?);
    }
    let mut metadata = serde_json::to_value(&clean)?;
    if let Some(object) = metadata.as_object_mut() {
        object.shift_remove("responses");
    }
    text += &format!("],{}\n", &serde_json::to_string(&metadata)?[1..]);
    output::write_file(path, text)
}
