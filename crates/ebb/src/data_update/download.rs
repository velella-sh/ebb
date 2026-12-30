//! Stub for `src/data-update/download.ts`.
//!
//! Types to port: LatestRelease.
//!
//! Data to port: DEFAULT_RELEASES_URL, RELEASE_LOG_FILE, RELEASE_LOG_SIGNATURE_FILE, MAXIMUM_BUNDLE_BYTES, MAXIMUM_SIGNATURE_BYTES, MAXIMUM_DELTA_BYTES.

use crate::errors::EbbError;
use serde_json::Value;

/// TS: `compareBundleVersions(left: string, right: string): number`
pub fn compare_bundle_versions(_left: &str, _right: &str) -> Result<f64, EbbError> {
    todo!()
}

/// TS: `download(url: string, limit: number, what: string, request: typeof fetch, extraHeaders?: Record<string, string>): Promise<DownloadResult>`
pub fn download(
    _url: &str,
    _limit: f64,
    _what: &str,
    _request: &Value,
    _extra_headers: Option<&Value>,
) -> Result<Value, EbbError> {
    todo!()
}

/// TS: `latestDataRelease(releases: Release[], only?: string, channel: "stable" | "next" = "stable"): LatestRelease | undefined`
pub fn latest_data_release(
    _releases: &[Value],
    _only: Option<&str>,
    _channel: Option<&str>,
) -> Result<Option<Value>, EbbError> {
    todo!()
}

/// TS: `findLatestRelease(releasesUrl: string, version: string | undefined, request: typeof fetch, channel: "stable" | "next" = "stable", etag?: string | undefined): Promise<FindReleaseResult>`
pub fn find_latest_release(
    _releases_url: &str,
    _version: Option<&str>,
    _request: &Value,
    _channel: Option<&str>,
    _etag: Option<&str>,
) -> Result<Value, EbbError> {
    todo!()
}
