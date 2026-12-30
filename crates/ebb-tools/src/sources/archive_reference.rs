//! Ported from `tools/sources/archive-reference.ts`.

use crate::js::{self, re};
use serde_json::Value;
use velella_ebb::registry::is_iso_date;
use velella_ebb::validate::js::Url;

/// The day of a 14-digit capture timestamp.
pub fn capture_day(timestamp: &str) -> String {
    let part = |from: usize, to: usize| {
        let to = to.min(timestamp.len());
        timestamp.get(from.min(to)..to).unwrap_or_default()
    };
    format!("{}-{}-{}", part(0, 4), part(4, 6), part(6, 8))
}

/// The capture timestamp of a Wayback Machine address.
pub fn replay_timestamp(url: &str) -> Option<&str> {
    let pattern = re!(r"^https://web\.archive\.org/web/(\d{14})(?:[a-z]{2}_)?/https?://");
    js::first(pattern, url)?.get(1).map(|found| found.as_str())
}

/// Whether the timestamp names a real capture moment.
pub fn valid_capture_timestamp(timestamp: &str) -> bool {
    js::test(re!(r"^\d{8}(?:[01]\d|2[0-3])[0-5]\d[0-5]\d$"), timestamp)
        && !timestamp.ends_with("000000")
        && is_iso_date(&Value::from(capture_day(timestamp)))
}

/// Whether a capture's original address is the source itself.
pub fn matches_capture_source(input: &Url, original: &Url) -> bool {
    original.protocol == input.protocol
        && original.username.is_empty()
        && original.password.is_empty()
        && original.host == input.host
        && original.path == input.path
        && original.query == input.query
}

/// Validates an immutable reference offline. The archival tool verifies the capture itself.
pub fn has_archive_reference(archive_url: &Value, archived_at: &Value) -> bool {
    let (Some(url), Some(day)) = (archive_url.as_str(), archived_at.as_str()) else {
        return false;
    };
    if !is_iso_date(archived_at) {
        return false;
    }
    if let Some(timestamp) = replay_timestamp(url) {
        return valid_capture_timestamp(timestamp) && capture_day(timestamp) == day;
    }
    js::test(
        re!(
            r"^https://(?:archive\.(?:today|ph|is|li|md|vn)/(?!(?:newest|submit|search)$)[a-z\d]{4,12}|raw\.githubusercontent\.com/[^/]+/[^/]+/[a-f0-9]{40}/.+|gitlab\.com/(?:[\w.-]+/){2,}-/raw/[a-f0-9]{40}/[^?#]+)$",
            "i"
        ),
        url,
    )
}
