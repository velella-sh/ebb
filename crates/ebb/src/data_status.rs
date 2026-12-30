//! Ported from `src/data-status.ts`.

use std::path::Path;
use std::time::{SystemTime, UNIX_EPOCH};

use serde::Serialize;
use serde_json::Value;

use crate::cache_paths::default_cache_directory;
use crate::data_signature::VerifiedSigner;
use crate::data_source::{ActiveData, get_active_data_sync};
use crate::errors::EbbError;
use crate::purl::js_cmp;
use crate::types::domain::{DataInfo, DataOrigin};

pub const DATA_STATUS_SCHEMA_VERSION: &str = "ebb.data-status.v1";
/// Evidence older than this is called stale in every output.
pub const STALE_AFTER_DAYS: i64 = 30;

#[derive(Clone, Debug, Default)]
pub struct DataStatusOptions {
    pub now: Option<SystemTime>,
    pub max_age_days: Option<f64>,
    pub cache_directory: Option<String>,
}

#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DataStatus {
    pub schema_version: &'static str,
    pub source: &'static str,
    pub version: String,
    pub created_at: Option<String>,
    pub content_digest: Option<String>,
    pub reviewed_through: String,
    pub age_days: i64,
    /// `createdAt` or `reviewedThrough`.
    pub age_basis: &'static str,
    pub stale_after_days: i64,
    pub stale: bool,
    pub signer: Option<VerifiedSigner>,
    pub cache_directory: String,
    pub origin: &'static str,
    pub cache_path: String,
    pub has_rollback: bool,
    pub rollback_version: Option<String>,
    pub warnings: Vec<String>,
}

fn configured_threshold(custom: Option<f64>) -> i64 {
    if let Some(custom) = custom.filter(|c| *c >= 0.0) {
        return custom.floor() as i64;
    }
    // `Number.parseInt`: leading space, a sign, then as many digits as there are.
    let parsed = std::env::var("EBB_DATA_MAX_AGE_DAYS")
        .ok()
        .and_then(|value| {
            let value = value.trim_start();
            let value = value.strip_prefix('+').unwrap_or(value);
            let digits: String = value.chars().take_while(char::is_ascii_digit).collect();
            digits.parse::<i64>().ok()
        });
    parsed.unwrap_or(STALE_AFTER_DAYS)
}

fn milliseconds(time: SystemTime) -> i64 {
    match time.duration_since(UNIX_EPOCH) {
        Ok(after) => after.as_millis() as i64,
        Err(before) => -(before.duration().as_millis() as i64),
    }
}

/// A rollback copy: `previous.json`, else the newest other version in the cache.
fn rollback_version(cache: &str, data: &ActiveData) -> Option<String> {
    let directory = Path::new(cache).join("data");
    let previous = directory.join("previous.json");
    if previous.exists() {
        let text = std::fs::read(previous).ok()?;
        let parsed: Value = serde_json::from_str(&String::from_utf8_lossy(&text)).ok()?;
        return parsed["version"]
            .as_str()
            .filter(|v| !v.is_empty())
            .map(str::to_owned);
    }
    let mut versions: Vec<String> = std::fs::read_dir(directory)
        .ok()?
        .filter_map(Result::ok)
        .filter(|entry| entry.file_type().is_ok_and(|kind| kind.is_dir()))
        .filter_map(|entry| entry.file_name().into_string().ok())
        .filter(|name| is_version_prefix(name))
        .filter(|name| data.info.source != "cache" || *name != data.info.version)
        .collect();
    versions.sort_by(|a, b| js_cmp(a, b));
    versions.pop()
}

/// `^\d{4}\.\d{2}\.\d{2}`.
pub(crate) fn is_version_prefix(name: &str) -> bool {
    name.len() >= 10
        && name.bytes().take(10).enumerate().all(|(i, byte)| match i {
            4 | 7 => byte == b'.',
            _ => byte.is_ascii_digit(),
        })
}

pub fn data_status_from(
    data: &ActiveData,
    now: Option<SystemTime>,
    cache_directory: Option<&str>,
    max_age_days: Option<f64>,
) -> DataStatus {
    let info = &data.info;
    let cache = cache_directory.map_or_else(default_cache_directory, str::to_owned);
    let age_basis = if info.created_at.as_deref().is_some_and(|c| !c.is_empty()) {
        "createdAt"
    } else {
        "reviewedThrough"
    };
    let since = info
        .created_at
        .clone()
        .unwrap_or_else(|| format!("{}T00:00:00Z", info.reviewed_through));
    let age_days = chrono::DateTime::parse_from_rfc3339(&since).map_or(0, |since| {
        let now = milliseconds(now.unwrap_or_else(SystemTime::now));
        (now - since.timestamp_millis())
            .div_euclid(86_400_000)
            .max(0)
    });
    let stale_after_days = configured_threshold(max_age_days);
    let stale = age_days > stale_after_days;
    let mut warnings = info.warnings.clone();
    if stale {
        warnings.push(format!(
            "Data is {age_days} days old (exceeds {stale_after_days}d freshness threshold). Run 'ebb update' to refresh."
        ));
    }
    let rollback = rollback_version(&cache, data);
    DataStatus {
        schema_version: DATA_STATUS_SCHEMA_VERSION,
        source: info.source,
        version: info.version.clone(),
        created_at: info.created_at.clone(),
        content_digest: info.content_digest.clone(),
        reviewed_through: info.reviewed_through.clone(),
        age_days,
        age_basis,
        stale_after_days,
        stale,
        signer: info.signer.clone(),
        cache_directory: cache.clone(),
        origin: if info.source == "bundled" {
            "package"
        } else {
            "cache"
        },
        cache_path: cache,
        has_rollback: rollback.is_some(),
        rollback_version: rollback,
        warnings,
    }
}

/// The compact description of the data in use that is attached to scan and check results.
pub fn data_info_from(
    data: &ActiveData,
    now: Option<SystemTime>,
    max_age_days: Option<f64>,
) -> DataInfo {
    let status = data_status_from(data, now, None, max_age_days);
    DataInfo {
        source: match status.source {
            "cache" => DataOrigin::Cache,
            "pinned" => DataOrigin::Pinned,
            _ => DataOrigin::Bundled,
        },
        version: status.version,
        created_at: status.created_at,
        reviewed_through: status.reviewed_through,
        age_days: status.age_days,
        stale: status.stale,
    }
}

/// Which lifecycle data is active, and how old it is.
pub fn data_status(options: &DataStatusOptions) -> Result<DataStatus, EbbError> {
    let data = get_active_data_sync()?;
    Ok(data_status_from(
        &data,
        options.now,
        options.cache_directory.as_deref(),
        options.max_age_days,
    ))
}
