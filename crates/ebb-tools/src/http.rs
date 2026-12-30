//! The shared HTTP client. Ported from `tools/importers/kit/http.ts`.

use crate::importers::{Context, FetchOptions, Redirect};
use crate::recording::sha256;
use crate::{Error, Result};
use chrono::{DateTime, Utc};
use indexmap::IndexMap;
use std::collections::HashMap;
use std::sync::Mutex;
use std::time::{Duration, Instant};

pub const USER_AGENT: &str = "ebb-importer (+https://github.com/velella-sh/ebb)";

#[derive(Clone, Debug)]
pub struct Request {
    pub url: String,
    /// `GET` without a body, `POST` with one.
    pub body: Option<String>,
    pub headers: Vec<(String, String)>,
    /// `false` hands back the redirect response itself.
    pub follow: bool,
    pub timeout: Duration,
}

#[derive(Clone, Debug, Default)]
pub struct Response {
    pub status: u16,
    /// Lowercase names.
    pub headers: HashMap<String, String>,
    pub body: Vec<u8>,
    /// Where the request ended up after redirects.
    pub url: String,
}

impl Response {
    fn ok(&self) -> bool {
        (200..300).contains(&self.status)
    }

    fn header(&self, name: &str) -> Option<&str> {
        self.headers.get(name).map(String::as_str)
    }

    /// The text `Response.text()` gives: lossy UTF-8 without a byte order mark.
    fn text(&self) -> String {
        let text = String::from_utf8_lossy(&self.body);
        text.strip_prefix('\u{feff}').unwrap_or(&text).to_owned()
    }
}

/// One exchange with a server. Tests answer in place of the network.
pub trait Wire: Send + Sync {
    fn send(&self, request: &Request) -> std::result::Result<Response, String>;
}

pub struct Network;

impl Wire for Network {
    fn send(&self, request: &Request) -> std::result::Result<Response, String> {
        let mut config = ureq::Agent::config_builder()
            .timeout_global(Some(request.timeout))
            .http_status_as_error(false)
            .proxy(None);
        if !request.follow {
            config = config.max_redirects(0).max_redirects_will_error(false);
        }
        let agent: ureq::Agent = config.build().into();
        let text = |error: ureq::Error| error.to_string();
        let sent = match &request.body {
            None => {
                let mut builder = agent.get(&request.url);
                for (name, value) in &request.headers {
                    builder = builder.header(name, value);
                }
                builder.call()
            }
            Some(body) => {
                let mut builder = agent.post(&request.url);
                for (name, value) in &request.headers {
                    builder = builder.header(name, value);
                }
                builder.send(body.as_str())
            }
        };
        let mut response = sent.map_err(text)?;
        use ureq::ResponseExt as _;
        let url = response.get_uri().to_string();
        let status = response.status().as_u16();
        let headers = response
            .headers()
            .iter()
            .filter_map(|(name, value)| Some((name.to_string(), value.to_str().ok()?.to_owned())))
            .collect();
        let body = response
            .body_mut()
            .with_config()
            .limit(u64::MAX)
            .read_to_vec()
            .map_err(text)?;
        Ok(Response {
            status,
            headers,
            body,
            url,
        })
    }
}

#[derive(Debug)]
pub enum Failure {
    /// Stops the run: never retried.
    Fatal(Error),
    Transient(String),
}

/// Seconds to wait: what `retry-after` asks for, and at least the exponential backoff.
pub fn retry_seconds(value: Option<&str>, attempt: u32) -> f64 {
    let seconds = match value {
        None => 0.0,
        Some(value) if !value.is_empty() && value.bytes().all(|b| b.is_ascii_digit()) => {
            value.parse().unwrap_or(0.0)
        }
        Some(value) => DateTime::parse_from_rfc2822(value).map_or(0.0, |at| {
            (at.timestamp_millis() - Utc::now().timestamp_millis()) as f64 / 1000.0
        }),
    };
    f64::from(2u32.saturating_pow(attempt)).max(seconds)
}

/// Retries transient failures, 429 and server errors.
pub fn retry_http(
    attempts: u32,
    wait: &dyn Fn(Duration),
    mut read: impl FnMut() -> std::result::Result<Response, Failure>,
) -> Result<Response> {
    let mut attempt = 0;
    loop {
        let last = attempt + 1 >= attempts;
        match read() {
            Err(Failure::Fatal(error)) => return Err(error),
            Err(Failure::Transient(message)) if last => return Err(Error(message)),
            Err(Failure::Transient(_)) => wait(Duration::from_secs(1 << attempt)),
            Ok(response) => {
                let seconds = retry_seconds(response.header("retry-after"), attempt);
                if last || seconds > 120.0 || (response.status != 429 && response.status < 500) {
                    return Ok(response);
                }
                wait(Duration::from_secs_f64(seconds));
            }
        }
        attempt += 1;
    }
}

/// What a run read, without the bodies.
#[derive(Clone, Debug, serde::Serialize)]
pub struct Receipt {
    pub url: String,
    pub status: u16,
    pub sha256: String,
}

#[derive(Default)]
struct Hosts {
    next: HashMap<String, Instant>,
    cooldown: HashMap<String, Instant>,
    requests: u64,
    receipts: Vec<Receipt>,
}

/// One policy and request budget per run, with independent host spacing and cooldowns.
pub struct Transport {
    pub wire: Box<dyn Wire>,
    pub wait: fn(Duration),
    pub spacing: Box<dyn Fn(&str) -> Duration + Send + Sync>,
    pub cap: u64,
    state: Mutex<Hosts>,
}

impl Transport {
    pub fn new(wire: impl Wire + 'static) -> Self {
        Self {
            wire: Box::new(wire),
            wait: std::thread::sleep,
            spacing: Box::new(|_| Duration::ZERO),
            cap: u64::MAX,
            state: Mutex::default(),
        }
    }

    fn state(&self) -> std::sync::MutexGuard<'_, Hosts> {
        self.state
            .lock()
            .unwrap_or_else(|poison| poison.into_inner())
    }

    pub fn requests(&self) -> u64 {
        self.state().requests
    }

    pub fn receipts(&self) -> Vec<Receipt> {
        self.state().receipts.clone()
    }

    pub fn read(&self, request: &Request) -> std::result::Result<Response, Failure> {
        let host = host_of(&request.url);
        let remaining = {
            let mut state = self.state();
            let now = Instant::now();
            let blocked = state.cooldown.get(&host).copied().unwrap_or(now);
            if blocked.saturating_duration_since(now) > Duration::from_secs(120) {
                return Err(Failure::Fatal(Error(format!(
                    "Registry scan paused: HTTP 429 cooldown for {host}."
                ))));
            }
            if state.requests >= self.cap {
                return Err(Failure::Fatal(Error(format!(
                    "Registry scan paused: request cap ({}) reached.",
                    self.cap
                ))));
            }
            state.requests += 1;
            let start = state
                .next
                .get(&host)
                .copied()
                .unwrap_or(now)
                .max(blocked)
                .max(now);
            state
                .next
                .insert(host.clone(), start + (self.spacing)(&host));
            start.saturating_duration_since(now)
        };
        if !remaining.is_zero() {
            (self.wait)(remaining);
        }
        let response = self.wire.send(request).map_err(Failure::Transient)?;
        let mut state = self.state();
        if response.status == 429 {
            let seconds = retry_seconds(response.header("retry-after"), 0);
            let until = Instant::now() + Duration::from_secs_f64(seconds.min(1e9));
            state.cooldown.insert(host, until);
        }
        state.receipts.push(Receipt {
            url: request.url.clone(),
            status: response.status,
            sha256: sha256(&response.body),
        });
        Ok(response)
    }

    fn get(&self, url: &str, timeout: Duration) -> std::result::Result<Response, String> {
        self.wire.send(&Request {
            url: url.to_owned(),
            body: None,
            headers: vec![("user-agent".to_owned(), USER_AGENT.to_owned())],
            follow: true,
            timeout,
        })
    }

    /// A binary download for the few sources that [`Context::fetch_text`] cannot carry.
    pub fn bytes(&self, url: &str, timeout: Duration, attempts: u32) -> Result<Vec<u8>> {
        let mut attempt = 1;
        loop {
            let failure = match self.get(url, timeout) {
                Ok(response) if response.ok() => return Ok(response.body),
                Ok(response) => format!("GET {url} failed: HTTP {}", response.status),
                Err(message) => message,
            };
            if attempt >= attempts {
                return Err(Error(format!("GET {url} failed: {failure}")));
            }
            attempt += 1;
        }
    }

    /// Where a request ends up after redirects.
    pub fn final_url(&self, url: &str, timeout: Duration) -> Result<String> {
        let response = self.get(url, timeout).map_err(Error)?;
        if !response.ok() {
            return Err(Error(format!("GET {url} failed: HTTP {}", response.status)));
        }
        Ok(response.url)
    }

    /// Saves a page in the Wayback Machine and returns the address of the raw capture.
    pub fn archive_capture(&self, url: &str) -> Result<String> {
        let saved = self.final_url(
            &format!("https://web.archive.org/save/{url}"),
            Duration::from_secs(120),
        )?;
        let timestamp = saved
            .split("/web/")
            .nth(1)
            .and_then(|rest| rest.split_once('/'))
            .map(|(stamp, _)| stamp)
            .filter(|stamp| stamp.len() == 14 && stamp.bytes().all(|b| b.is_ascii_digit()))
            .ok_or_else(|| Error(format!("Could not archive {url}.")))?;
        Ok(format!("https://web.archive.org/web/{timestamp}id_/{url}"))
    }
}

/// `new URL(url).host`, for the http and https URLs importers read.
fn host_of(url: &str) -> String {
    let rest = url.split_once("://").map_or(url, |(_, rest)| rest);
    let authority = rest.split(['/', '?', '#']).next().unwrap_or_default();
    authority
        .rsplit('@')
        .next()
        .unwrap_or_default()
        .to_lowercase()
}

/// The target of a permanent redirect that stays on the original HTTPS origin.
fn same_origin_target(from: &str, location: &str) -> Option<String> {
    let host = host_of(from);
    let origin = format!("https://{host}");
    if !from.starts_with("https://") {
        return None;
    }
    if location.starts_with('/') && !location.starts_with("//") {
        return Some(format!("{origin}{location}"));
    }
    // shortcut: relative locations without a leading slash and explicit default ports are not followed.
    let rest = location.strip_prefix(&origin)?;
    rest.starts_with('/').then(|| location.to_owned())
}

#[derive(Clone, Default)]
struct Validators {
    etag: Option<String>,
    modified: Option<String>,
    body: String,
}

/// A context that reads from the network, for maintainer runs and scheduled CI.
pub struct LiveContext<'a> {
    pub transport: &'a Transport,
    pub now: DateTime<Utc>,
    pub github_token: Option<String>,
    cache: Mutex<IndexMap<String, Validators>>,
}

impl<'a> LiveContext<'a> {
    pub fn new(transport: &'a Transport, now: DateTime<Utc>, github_token: Option<String>) -> Self {
        Self {
            transport,
            now,
            github_token,
            cache: Mutex::default(),
        }
    }

    fn request(&self, url: &str, options: &FetchOptions, prior: Option<&Validators>) -> Request {
        let same_origin = options.redirect == Some(Redirect::SameOrigin);
        let mut headers = vec![
            ("user-agent", USER_AGENT.to_owned()),
            (
                "accept",
                options.accept.clone().unwrap_or_else(|| {
                    "application/json,text/plain,text/html;q=0.8,*/*;q=0.5".to_owned()
                }),
            ),
            // "*" makes Google redirect some requests to a machine translation.
            ("accept-language", "en".to_owned()),
        ];
        if same_origin
            && host_of(url) == "api.github.com"
            && url.starts_with("https://")
            && let Some(token) = &self.github_token
        {
            headers.push(("authorization", format!("Bearer {token}")));
        }
        if options.body.is_some() {
            headers.push(("content-type", "application/json".to_owned()));
        }
        if let Some(etag) = prior.and_then(|p| p.etag.clone()) {
            headers.push(("if-none-match", etag));
        }
        if let Some(modified) = prior.and_then(|p| p.modified.clone()) {
            headers.push(("if-modified-since", modified));
        }
        Request {
            url: url.to_owned(),
            body: options.body.clone(),
            headers: headers
                .into_iter()
                .map(|(name, value)| (name.to_owned(), value))
                .collect(),
            follow: options.redirect.is_none(),
            timeout: Duration::from_secs(30),
        }
    }
}

impl Context for LiveContext<'_> {
    fn now(&self) -> DateTime<Utc> {
        self.now
    }

    fn fetch_text(&self, url: &str, options: &FetchOptions) -> Result<String> {
        let method = if options.body.is_none() {
            "GET"
        } else {
            "POST"
        };
        let key = serde_json::to_string(&(url, &options.accept, options.redirect))?;
        let mut cache = self
            .cache
            .lock()
            .unwrap_or_else(|poison| poison.into_inner());
        let prior = (method == "GET" && !options.refresh)
            .then(|| cache.get(&key).cloned())
            .flatten();
        let response = retry_http(2, &self.transport.wait, || {
            let request = self.request(url, options, prior.as_ref());
            let response = self.transport.read(&request)?;
            match options.redirect {
                Some(Redirect::Error)
                    if (300..400).contains(&response.status) && response.status != 304 =>
                {
                    Err(Failure::Transient("unexpected redirect".to_owned()))
                }
                Some(Redirect::SameOrigin) if matches!(response.status, 301 | 308) => {
                    match response
                        .header("location")
                        .and_then(|location| same_origin_target(url, location))
                    {
                        Some(target) => self.transport.read(&Request {
                            url: target,
                            ..request
                        }),
                        None => Ok(response),
                    }
                }
                _ => Ok(response),
            }
        })
        .map_err(|error| {
            if error.0.starts_with("Registry scan paused") {
                return error;
            }
            let message: String = error.0.chars().take(120).collect();
            Error(format!("{method} {url} failed: {message}"))
        })?;
        if response.status == 304
            && let Some(prior) = prior
        {
            return Ok(prior.body);
        }
        if !response.ok() {
            return Err(Error(format!(
                "{method} {url} failed: HTTP {}",
                response.status
            )));
        }
        let body = response.text();
        if method == "GET" {
            let validators = Validators {
                etag: response.header("etag").map(str::to_owned),
                modified: response.header("last-modified").map(str::to_owned),
                body: body.clone(),
            };
            if validators.etag.is_some() || validators.modified.is_some() {
                // Bounded for large scans; the persistent candidate cache is separate.
                if cache.len() >= 32 {
                    cache.shift_remove_index(0);
                }
                cache.insert(key, validators);
            } else {
                cache.shift_remove(&key);
            }
        }
        Ok(body)
    }
}
