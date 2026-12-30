//! Ported from `src/data-update/download.ts`. Only `ebb update` reaches the network through here.

use std::collections::HashMap;
use std::io::Read;

use serde_json::Value;

use super::types::{data_update_error, update_failed};
use crate::errors::{EbbError, EbbErrorCode};
use crate::purl::locale_compare;

/// Where releases are listed.
pub const DEFAULT_RELEASES_URL: &str =
    "https://api.github.com/repos/velella-sh/ebb/releases?per_page=30";
pub const RELEASE_LOG_FILE: &str = "release-log.jsonl";
pub const RELEASE_LOG_SIGNATURE_FILE: &str = "release-log.jsonl.sigstore.json";

pub const MAXIMUM_BUNDLE_BYTES: usize = 20 * 1024 * 1024;
pub const MAXIMUM_SIGNATURE_BYTES: usize = 1024 * 1024;
pub const MAXIMUM_DELTA_BYTES: usize = 8 * 1024 * 1024;
const MAXIMUM_LISTING_BYTES: usize = 4 * 1024 * 1024;

#[derive(Clone, Debug, PartialEq)]
pub struct LatestRelease {
    pub version: String,
    pub bundle_url: String,
    pub signature_url: String,
    pub delta_url: Option<String>,
    pub release_log_url: Option<String>,
    pub release_log_signature_url: Option<String>,
}

/// One response. Header names are lowercase.
pub struct Response {
    pub status: u16,
    pub headers: HashMap<String, String>,
    pub body: Box<dyn Read>,
}

/// A request that got no response: a system error code (such as `ENOTFOUND`) and a message.
#[derive(Clone, Debug)]
pub struct FetchError {
    pub code: String,
    pub message: String,
}

/// TypeScript's injectable `fetch`: the URL and the request headers.
pub type Fetch = dyn Fn(&str, &[(String, String)]) -> Result<Response, FetchError> + Send + Sync;

/// `fetch` over `ureq`. Like Node's, it ignores the proxy variables.
#[cfg(feature = "update")]
pub fn default_fetch(url: &str, headers: &[(String, String)]) -> Result<Response, FetchError> {
    let agent: ureq::Agent = ureq::Agent::config_builder()
        .timeout_global(Some(std::time::Duration::from_secs(30)))
        .http_status_as_error(false)
        .proxy(None)
        .build()
        .into();
    let mut request = agent.get(url);
    for (name, value) in headers {
        request = request.header(name.as_str(), value.as_str());
    }
    let response = request.call().map_err(|error| {
        let code = match &error {
            ureq::Error::HostNotFound => "ENOTFOUND",
            ureq::Error::Timeout(_) => "ETIMEDOUT",
            ureq::Error::Io(io) if io.kind() == std::io::ErrorKind::ConnectionRefused => {
                "ECONNREFUSED"
            }
            ureq::Error::Io(io) if io.kind() == std::io::ErrorKind::ConnectionReset => "ECONNRESET",
            _ => "",
        };
        FetchError {
            code: code.to_owned(),
            message: error.to_string(),
        }
    })?;
    let status = response.status().as_u16();
    let headers = response
        .headers()
        .iter()
        .filter_map(|(name, value)| {
            Some((name.as_str().to_owned(), value.to_str().ok()?.to_owned()))
        })
        .collect();
    let body = response.into_body().into_reader();
    Ok(Response {
        status,
        headers,
        body: Box::new(body),
    })
}

/// Without the `update` feature there is no HTTP client, so a caller has to bring its own `Fetch`.
#[cfg(not(feature = "update"))]
pub fn default_fetch(_url: &str, _headers: &[(String, String)]) -> Result<Response, FetchError> {
    Err(FetchError {
        code: String::new(),
        message: "This build of Ebb has no HTTP client: the `update` feature is off.".to_owned(),
    })
}

/// Numeric ordering of bundle versions, with prerelease support.
pub fn compare_bundle_versions(left: &str, right: &str) -> f64 {
    let parts = |version: &str| {
        let mut split = version.split('-');
        let numbers: Vec<f64> = split
            .next()
            .unwrap_or_default()
            .split('.')
            .map(|n| {
                if n.is_empty() {
                    0.0
                } else {
                    n.parse().unwrap_or(f64::NAN)
                }
            })
            .collect();
        (numbers, split.next().map(str::to_owned))
    };
    let ((a, a_pre), (b, b_pre)) = (parts(left), parts(right));
    for index in 0..a.len().max(b.len()) {
        let difference = a.get(index).unwrap_or(&0.0) - b.get(index).unwrap_or(&0.0);
        if difference != 0.0 {
            return difference;
        }
    }
    // A stable release is newer than a prerelease of the same version.
    match (a_pre, b_pre) {
        (None, Some(_)) => 1.0,
        (Some(_), None) => -1.0,
        (Some(a), Some(b)) => f64::from(locale_compare(&a, &b) as i8),
        (None, None) => 0.0,
    }
}

/// `https`, or plain `http` to this machine only.
fn assert_safe_url(url: &str, what: &str) -> Result<(), EbbError> {
    let parsed = url.split_once("://").and_then(|(scheme, rest)| {
        let authority = rest.split(['/', '?', '#']).next().unwrap_or_default();
        let host_port = authority.rsplit_once('@').map_or(authority, |(_, h)| h);
        let host = match host_port.strip_prefix('[') {
            Some(v6) => format!("[{}]", v6.split_once(']')?.0),
            None => host_port.split(':').next().unwrap_or_default().to_owned(),
        };
        (!host.is_empty()).then(|| (scheme.to_lowercase(), host.to_lowercase()))
    });
    let Some((scheme, host)) = parsed else {
        return Err(update_failed(format!("{what} is not a valid URL: {url}")));
    };
    let loopback = ["127.0.0.1", "[::1]", "localhost"].contains(&host.as_str());
    if scheme != "https" && !(scheme == "http" && loopback) {
        return Err(update_failed(format!(
            "{what} must use https (plain http is allowed only for localhost): {url}"
        )));
    }
    Ok(())
}

const RATE_LIMIT_STEP: &str =
    "Wait before retrying, configure a GitHub token, or use a custom mirror with EBB_RELEASES_URL.";
const PROXY_STEP: &str =
    "Verify your HTTP_PROXY, HTTPS_PROXY, or ALL_PROXY configuration and credentials.";

fn network_error(error: &FetchError, what: &str) -> EbbError {
    let code = error.code.to_uppercase();
    let details = &error.message;
    let message = details.to_lowercase();
    let has = |needle: &str| message.contains(needle);
    let fail = |reason: String, kind, step| {
        data_update_error(
            format!("Could not download {what}: {reason} {details}"),
            kind,
            Some(step),
        )
    };
    if has("429") || has("rate limit") {
        return fail(
            "HTTP 429 rate limit exceeded.".to_owned(),
            EbbErrorCode::RateLimited,
            RATE_LIMIT_STEP,
        );
    }
    if code == "ENOTFOUND"
        || code == "EAI_AGAIN"
        || ["getaddrinfo", "enotfound", "eai_again", "dns"]
            .iter()
            .any(|n| has(n))
    {
        let found = if code.is_empty() { "ENOTFOUND" } else { &code };
        return fail(
            format!("DNS resolution failed ({found})."),
            EbbErrorCode::DnsFailure,
            "Check your DNS settings, verify the hostname in EBB_RELEASES_URL or EBB_DATA_URL, or use a local mirror.",
        );
    }
    if code == "EPROXY" || has("proxy") || has("407") {
        return fail(
            "Proxy error encountered.".to_owned(),
            EbbErrorCode::ProxyError,
            PROXY_STEP,
        );
    }
    let found = if code.is_empty() { "no-network" } else { &code };
    fail(
        format!("Network is unreachable or connection failed ({found})."),
        EbbErrorCode::NoNetwork,
        "Check your internet connection or use 'ebb update --from <bundle>' for air-gapped updates.",
    )
}

pub struct DownloadResult {
    pub bytes: Vec<u8>,
    pub status: u16,
    pub headers: HashMap<String, String>,
}

pub fn download(
    url: &str,
    limit: usize,
    what: &str,
    request: &Fetch,
    extra_headers: &[(String, String)],
) -> Result<DownloadResult, EbbError> {
    assert_safe_url(url, what)?;
    let mut headers = vec![
        ("user-agent".to_owned(), "ebb-data-update".to_owned()),
        (
            "accept".to_owned(),
            "application/octet-stream, application/json".to_owned(),
        ),
    ];
    headers.extend_from_slice(extra_headers);
    let mut response: Option<Response> = None;
    let mut last_error = None;
    for attempt in 0..2 {
        match request(url, &headers) {
            Ok(found) => {
                if found.status == 429 {
                    return Err(data_update_error(
                        format!("Could not download {what}: HTTP 429 rate limit exceeded."),
                        EbbErrorCode::RateLimited,
                        Some(RATE_LIMIT_STEP),
                    ));
                }
                if found.status == 407 {
                    return Err(data_update_error(
                        format!(
                            "Could not download {what}: HTTP 407 Proxy Authentication Required."
                        ),
                        EbbErrorCode::ProxyError,
                        Some(PROXY_STEP),
                    ));
                }
                if found.status == 304 {
                    return Ok(DownloadResult {
                        bytes: Vec::new(),
                        status: 304,
                        headers: found.headers,
                    });
                }
                let retry = found.status >= 500 && attempt == 0;
                response = Some(found);
                if !retry {
                    break;
                }
            }
            Err(error) => last_error = Some(error),
        }
    }
    let Some(response) = response else {
        let error = last_error.unwrap_or(FetchError {
            code: String::new(),
            message: String::new(),
        });
        return Err(network_error(&error, what));
    };
    if !(200..300).contains(&response.status) {
        return Err(update_failed(format!(
            "Could not download {what}: HTTP {}.",
            response.status
        )));
    }
    let too_large = || update_failed(format!("{what} is larger than the {limit}-byte limit."));
    let declared = response
        .headers
        .get("content-length")
        .and_then(|length| length.trim().parse::<f64>().ok());
    if declared.is_some_and(|declared| declared > limit as f64) {
        return Err(too_large());
    }
    let mut bytes = Vec::new();
    response
        .body
        .take(limit as u64 + 1)
        .read_to_end(&mut bytes)?;
    if bytes.len() > limit {
        return Err(too_large());
    }
    Ok(DownloadResult {
        bytes,
        status: response.status,
        headers: response.headers,
    })
}

/// `data-v2026.10.16[.2][-next.1]`.
fn tag_version(tag: &str) -> Option<&str> {
    let version = tag.strip_prefix("data-v")?;
    let (numbers, pre) = match version.split_once('-') {
        Some((numbers, pre)) => (numbers, Some(pre)),
        None => (version, None),
    };
    let widths: Vec<usize> = numbers.split('.').map(str::len).collect();
    let digits = numbers
        .split('.')
        .all(|n| !n.is_empty() && n.bytes().all(|b| b.is_ascii_digit()));
    let shaped = matches!(widths.as_slice(), [4, 2, 2] | [4, 2, 2, _]);
    let pre_shaped = pre.is_none_or(|pre| {
        !pre.is_empty() && pre.chars().all(|c| c.is_ascii_alphanumeric() || c == '.')
    });
    (digits && shaped && pre_shaped).then_some(version)
}

/// The newest `data-v…` release that has both a bundle and its signature.
pub fn latest_data_release(
    releases: &[Value],
    only: Option<&str>,
    channel: &str,
) -> Option<LatestRelease> {
    let mut best: Option<LatestRelease> = None;
    for release in releases {
        let Some(version) = release["tag_name"].as_str().and_then(tag_version) else {
            continue;
        };
        let set = |key: &str| release[key].as_bool() == Some(true);
        if set("draft") || only.is_some_and(|only| only != version) {
            continue;
        }
        if channel == "stable" && (set("prerelease") || version.contains('-')) {
            continue;
        }
        let asset = |name: String| {
            release["assets"]
                .as_array()?
                .iter()
                .find(|asset| asset["name"] == name.as_str())
                .map(|asset| {
                    asset["browser_download_url"]
                        .as_str()
                        .unwrap_or_default()
                        .to_owned()
                })
        };
        let (Some(bundle_url), Some(signature_url)) = (
            asset(format!("ebb-data-{version}.json")),
            asset(format!("ebb-data-{version}.json.sigstore.json")),
        ) else {
            continue;
        };
        if best
            .as_ref()
            .is_none_or(|best| compare_bundle_versions(version, &best.version) > 0.0)
        {
            best = Some(LatestRelease {
                version: version.to_owned(),
                bundle_url,
                signature_url,
                // `.delta-large.json` is over the 0.3.x memory budget; the name hides it from those readers.
                delta_url: ["delta", "delta-large"]
                    .iter()
                    .find_map(|kind| asset(format!("ebb-data-{version}.{kind}.json"))),
                release_log_url: asset(RELEASE_LOG_FILE.to_owned()),
                release_log_signature_url: asset(RELEASE_LOG_SIGNATURE_FILE.to_owned()),
            });
        }
    }
    best
}

pub enum FindReleaseResult {
    Found {
        release: LatestRelease,
        etag: Option<String>,
    },
    NotModified,
}

/// The newest release the listing offers, or the exact one asked for; its absence is an error.
pub fn find_latest_release(
    releases_url: &str,
    version: Option<&str>,
    request: &Fetch,
    channel: &str,
    etag: Option<&str>,
) -> Result<FindReleaseResult, EbbError> {
    let headers: Vec<(String, String)> = etag
        .filter(|etag| !etag.is_empty())
        .map(|etag| ("if-none-match".to_owned(), etag.to_owned()))
        .into_iter()
        .collect();
    let download = download(
        releases_url,
        MAXIMUM_LISTING_BYTES,
        "the release list",
        request,
        &headers,
    )?;
    if download.status == 304 {
        return Ok(FindReleaseResult::NotModified);
    }
    let releases: Vec<Value> = serde_json::from_str(&String::from_utf8_lossy(&download.bytes))
        .map_err(|_| update_failed("The release list is not valid JSON."))?;
    let release = latest_data_release(&releases, version, channel).ok_or_else(|| {
        update_failed(match version {
            Some(version) => format!("No signed data release {version} was found."),
            None => "No signed data release was found.".to_owned(),
        })
    })?;
    Ok(FindReleaseResult::Found {
        release,
        etag: download.headers.get("etag").cloned(),
    })
}
