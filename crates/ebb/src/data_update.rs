//! Ported from `src/data-update.ts`. The only place besides the importers that may use the network.

pub mod apply;
pub mod cache;
pub mod delta;
pub mod download;
pub mod osv_lines;
pub mod rule_output;
pub mod runtime_support;
pub mod types;
pub mod unmaintained;
pub mod unpatched;
pub mod verify;

use std::path::Path;
use std::sync::LazyLock;

use regex::Regex;
use serde_json::{Map, Value};

use crate::cache_paths::default_cache_directory;
use crate::cli::node_fs_error;
use crate::data_source::{
    ActiveData, BUNDLE_FILE, DataSourceOptions, cached_bundle_directory, resolve_active_data_sync,
};
use crate::errors::{EbbError, EbbErrorCode};
use crate::upcoming::{parse_within_window, today};

use apply::{
    PendingUpdate, apply_update, compute_rule_delta_summary, describe_source, rule_changes,
    up_to_date_result,
};
use cache::RELEASES_ETAG_FILE;
use delta::{
    LARGE_DELTA_MEMORY_BYTES, check_delta_target_signature, delta_base_matches, parse_data_delta,
    reconstruct_data_delta,
};
use download::{
    DEFAULT_RELEASES_URL, Fetch, FindReleaseResult, LatestRelease, MAXIMUM_BUNDLE_BYTES,
    MAXIMUM_DELTA_BYTES, MAXIMUM_SIGNATURE_BYTES, RELEASE_LOG_FILE, RELEASE_LOG_SIGNATURE_FILE,
    compare_bundle_versions, default_fetch, download, find_latest_release,
};
use types::{
    DATA_UPDATE_SCHEMA_VERSION, DataRef, DataUpdateOptions, DataUpdateResult, data_update_error,
    update_failed,
};
use verify::{
    AuthenticatedReleaseLog, authenticate_release_log, read_optional_file, verify_release,
};

fn is_data_version(version: &str) -> bool {
    static SHAPE: LazyLock<Regex> = LazyLock::new(|| {
        Regex::new(r"^[0-9]{4}\.[0-9]{2}\.[0-9]{2}(?:\.[0-9]+)?(?:-[a-zA-Z0-9.]+)?$")
            .expect("a constant pattern")
    });
    SHAPE.is_match(version)
}

fn up_to_date(before: &ActiveData, cache: &str) -> Result<DataUpdateResult, EbbError> {
    let rules = rule_changes(before, &Map::new())?;
    let info = &before.info;
    Ok(up_to_date_result(
        info,
        rules,
        cache,
        info.created_at.clone(),
        info.content_digest.clone(),
        info.signer.clone(),
    ))
}

fn read_file(path: impl AsRef<Path>, what: &str) -> Result<Vec<u8>, EbbError> {
    let path = path.as_ref();
    std::fs::read(path).map_err(|error| {
        let path = path.display().to_string();
        let cause = node_fs_error(&error, &path).message;
        update_failed(format!("Could not read {what} at \"{path}\": {cause}"))
    })
}

fn sibling(path: &str, name: &str) -> String {
    let directory = Path::new(path)
        .parent()
        .filter(|parent| !parent.as_os_str().is_empty())
        .unwrap_or(Path::new("."));
    directory.join(name).to_string_lossy().into_owned()
}

fn local_release_log(
    beside: &str,
    options: &DataSourceOptions,
) -> Result<Option<AuthenticatedReleaseLog>, EbbError> {
    let log = read_optional_file(Path::new(&sibling(beside, RELEASE_LOG_FILE)))?;
    let signature = read_optional_file(Path::new(&sibling(beside, RELEASE_LOG_SIGNATURE_FILE)))?;
    match (log, signature) {
        (Some(log), Some(signature)) => Ok(Some(authenticate_release_log(
            &log,
            &String::from_utf8_lossy(&signature),
            options,
        )?)),
        _ => Ok(None),
    }
}

struct Run<'a> {
    options: &'a DataUpdateOptions,
    before: ActiveData,
    cache: String,
}

impl Run<'_> {
    fn install_delta(&self, delta_path: &str) -> Result<DataUpdateResult, EbbError> {
        let options = self.options;
        let delta_bytes = read_file(delta_path, "delta file")?;
        let delta = parse_data_delta(&delta_bytes, LARGE_DELTA_MEMORY_BYTES)?;
        let base = if let Some(base) = &options.base {
            read_file(base, "base bundle")?
        } else {
            if self.before.info.source != "cache" {
                return Err(update_failed(
                    "A local delta needs the base bundle. Pass --base <bundle> or activate the matching cached data first.",
                ));
            }
            let cached =
                cached_bundle_directory(&self.cache, &self.before.info.version).join(BUNDLE_FILE);
            std::fs::read(&cached).map_err(|_| {
                update_failed(format!(
                    "The active cached base bundle is missing at \"{}\". Pass --base <bundle>.",
                    cached.display()
                ))
            })?
        };
        if !delta_base_matches(&delta, &base) {
            return Err(update_failed(
                "Refusing delta: the supplied base bundle does not match the delta base identity.",
            ));
        }
        let bytes = reconstruct_data_delta(&delta, &base, LARGE_DELTA_MEMORY_BYTES)?;
        let target = &delta["manifest"]["target"];
        let signature_path = options.signature.clone().unwrap_or_else(|| {
            sibling(
                delta_path,
                target["signature"]["name"].as_str().unwrap_or_default(),
            )
        });
        let signature =
            String::from_utf8_lossy(&read_file(&signature_path, "target signature file")?)
                .into_owned();
        check_delta_target_signature(&delta, signature.as_bytes(), None)?;
        let release = LatestRelease {
            version: target["version"].as_str().unwrap_or_default().to_owned(),
            bundle_url: delta_path.to_owned(),
            signature_url: signature_path,
            delta_url: Some(delta_path.to_owned()),
            release_log_url: None,
            release_log_signature_url: None,
        };
        let verified = verify_release(&release, &bytes, &signature, &options.source)?;
        let release_log = if options.version.is_none() {
            local_release_log(delta_path, &options.source)?
        } else {
            None
        };
        self.apply(bytes, signature, verified, release_log, None)
    }

    fn install_bundle(&self, path: &str) -> Result<DataUpdateResult, EbbError> {
        let options = self.options;
        let bytes = read_file(path, "bundle file")?;
        let signature_path = options
            .signature
            .clone()
            .unwrap_or_else(|| format!("{path}.sigstore.json"));
        let signature = std::fs::read(&signature_path).map_err(|error| {
            let error = node_fs_error(&error, &signature_path).message;
            update_failed(format!(
                "Could not read signature file at \"{signature_path}\": {error}. Signature file must be present alongside the bundle."
            ))
        })?;
        let signature = String::from_utf8_lossy(&signature).into_owned();
        let parsed: Value =
            serde_json::from_str(&String::from_utf8_lossy(&bytes)).map_err(|_| {
                update_failed(format!("The bundle file at \"{path}\" is not valid JSON."))
            })?;
        let version = parsed["manifest"]["version"]
            .as_str()
            .filter(|version| is_data_version(version))
            .ok_or_else(|| {
                update_failed(format!(
                    "The bundle at \"{path}\" does not specify a valid version in its manifest."
                ))
            })?;
        let release = LatestRelease {
            version: version.to_owned(),
            bundle_url: path.to_owned(),
            signature_url: signature_path,
            delta_url: None,
            release_log_url: None,
            release_log_signature_url: None,
        };
        let verified = verify_release(&release, &bytes, &signature, &options.source)?;
        let release_log = if options.version.is_none() {
            local_release_log(path, &options.source)?
        } else {
            None
        };
        self.apply(bytes, signature, verified, release_log, None)
    }

    fn apply(
        &self,
        bytes: Vec<u8>,
        signature: String,
        verified: crate::data_source::VerifiedDataBundle,
        release_log: Option<AuthenticatedReleaseLog>,
        releases_etag: Option<String>,
    ) -> Result<DataUpdateResult, EbbError> {
        let empty = Map::new();
        let rules = rule_changes(
            &self.before,
            verified.bundle["files"].as_object().unwrap_or(&empty),
        )?;
        apply_update(
            PendingUpdate {
                bytes,
                signature,
                verified,
                rules,
                cache: self.cache.clone(),
                release_log,
                releases_etag,
            },
            self.options,
        )
    }

    fn install_latest(
        &self,
        releases_url: &str,
        request: &Fetch,
    ) -> Result<DataUpdateResult, EbbError> {
        let options = self.options;
        let etag_path = Path::new(&self.cache).join("data").join(RELEASES_ETAG_FILE);
        // No cached etag is not an error.
        let etag = std::fs::read_to_string(etag_path)
            .ok()
            .map(|raw| raw.trim().to_owned())
            .filter(|etag| !etag.is_empty());
        let found = find_latest_release(
            releases_url,
            options.version.as_deref(),
            request,
            options.channel.as_deref().unwrap_or("stable"),
            etag.as_deref(),
        )?;
        let FindReleaseResult::Found { release, etag } = found else {
            return up_to_date(&self.before, &self.cache);
        };
        let info = &self.before.info;
        if options.check {
            let rules = rule_changes(&self.before, &Map::new())?;
            let newer = compare_bundle_versions(&release.version, &info.version) > 0.0;
            if !newer
                || (info.source == "bundled"
                    && release.version.as_str() <= info.reviewed_through.as_str())
            {
                return up_to_date(&self.before, &self.cache);
            }
            return Ok(DataUpdateResult {
                schema_version: DATA_UPDATE_SCHEMA_VERSION,
                status: "update-available",
                from: describe_source(info),
                to: DataRef {
                    source: "remote".to_owned(),
                    version: release.version,
                },
                created_at: None,
                content_digest: None,
                signer: None,
                summary: Some(compute_rule_delta_summary(&rules)),
                rules,
                cache_directory: self.cache.clone(),
                skipped: None,
            });
        }

        let version = &release.version;
        let fetch = |url: &str, limit: usize, what: String| {
            download(url, limit, &what, request, &[]).map(|found| found.bytes)
        };
        let signature_bytes = || {
            fetch(
                &release.signature_url,
                MAXIMUM_SIGNATURE_BYTES,
                format!("the signature of {version}"),
            )
        };
        let full = || -> Result<(Vec<u8>, String), EbbError> {
            let bytes = fetch(
                &release.bundle_url,
                MAXIMUM_BUNDLE_BYTES,
                format!("data bundle {version}"),
            )?;
            let signature = String::from_utf8_lossy(&signature_bytes()?).into_owned();
            Ok((bytes, signature))
        };
        let base = match &release.delta_url {
            Some(url) if info.source == "cache" => {
                let cached = cached_bundle_directory(&self.cache, &info.version).join(BUNDLE_FILE);
                std::fs::read(cached).ok().map(|base| (url, base))
            }
            _ => None,
        };
        let (bytes, signature) = match base {
            None => full()?,
            Some((delta_url, base)) => {
                let delta = fetch(
                    delta_url,
                    MAXIMUM_DELTA_BYTES,
                    format!("the delta for {version}"),
                )?;
                let delta = parse_data_delta(&delta, LARGE_DELTA_MEMORY_BYTES)?;
                let targets = delta["manifest"]["target"]["version"]
                    .as_str()
                    .unwrap_or_default();
                if targets != version {
                    return Err(update_failed(format!(
                        "Refusing delta: it targets {targets}, not {version}."
                    )));
                }
                if delta_base_matches(&delta, &base) {
                    let signature = signature_bytes()?;
                    let path = release.signature_url.split(['?', '#']).next();
                    let name = path.and_then(|path| path.rsplit('/').next());
                    check_delta_target_signature(&delta, &signature, name)?;
                    let bytes = reconstruct_data_delta(&delta, &base, LARGE_DELTA_MEMORY_BYTES)?;
                    (bytes, String::from_utf8_lossy(&signature).into_owned())
                } else {
                    full()?
                }
            }
        };
        let verified = verify_release(&release, &bytes, &signature, &options.source)?;

        let mut release_log = None;
        if options.version.is_none()
            && let (Some(log_url), Some(signature_url)) =
                (&release.release_log_url, &release.release_log_signature_url)
        {
            let log = fetch(
                log_url,
                MAXIMUM_BUNDLE_BYTES,
                format!("the release log of {version}"),
            )?;
            let log_signature = fetch(
                signature_url,
                MAXIMUM_SIGNATURE_BYTES,
                format!("the release log signature of {version}"),
            )?;
            release_log = Some(authenticate_release_log(
                &log,
                &String::from_utf8_lossy(&log_signature),
                &options.source,
            )?);
        }
        self.apply(bytes, signature, verified, release_log, etag)
    }
}

/// Downloads the newest signed data bundle into the user cache. It runs only when the user asks. The download is
/// verified completely before anything is written, so a refused update leaves the previous data in place.
pub fn update(options: &DataUpdateOptions) -> Result<DataUpdateResult, EbbError> {
    let cache = options
        .source
        .cache_directory
        .clone()
        .unwrap_or_else(default_cache_directory);
    let releases_url = options.releases_url.clone().unwrap_or_else(|| {
        ["EBB_RELEASES_URL", "EBB_DATA_URL"]
            .iter()
            .find_map(|name| std::env::var(name).ok())
            .unwrap_or_else(|| DEFAULT_RELEASES_URL.to_owned())
    });
    let given = |value: &Option<String>| value.as_deref().is_some_and(|v| !v.is_empty());
    let (from, delta) = (given(&options.from), given(&options.delta));
    if from && delta {
        return Err(update_failed(
            "Use either --from for a full bundle or --delta for a delta manifest, not both.",
        ));
    }
    let offline = options.offline || std::env::var("EBB_OFFLINE").is_ok_and(|value| value == "1");
    if offline && !from && !delta {
        return Err(data_update_error(
            "Cannot update data: Ebb is running in offline mode (EBB_OFFLINE=1). Network requests are disabled.",
            EbbErrorCode::Offline,
            Some(
                "Unset EBB_OFFLINE or remove the --offline flag, or update from a local file using --from <bundle>.",
            ),
        ));
    }
    if let Some(version) = &options.version
        && !is_data_version(version)
    {
        return Err(data_update_error(
            format!("\"{version}\" is not a data version. Use a version such as 2026.10.01."),
            EbbErrorCode::InvalidDataVersion,
            None,
        ));
    }
    let mut source = options.source.clone();
    source.pinned_version = None;
    let before = resolve_active_data_sync(&source)?;

    if let Some(window) = &options.if_older_than {
        let window = parse_within_window(Some(&Value::from(window.as_str())), &today())?;
        let info = &before.info;
        if info.source == "cache" {
            let since = info
                .created_at
                .clone()
                .unwrap_or_else(|| format!("{}T00:00:00Z", info.reviewed_through));
            let age = chrono::DateTime::parse_from_rfc3339(&since).map_or(0, |since| {
                let elapsed = chrono::Utc::now().signed_duration_since(since);
                elapsed.num_milliseconds().div_euclid(86_400_000).max(0)
            });
            if age as f64 <= window.days {
                let mut result = up_to_date(&before, &cache)?;
                result.skipped = Some(true);
                return Ok(result);
            }
        }
    }

    let run = Run {
        options,
        before,
        cache,
    };
    if let Some(path) = options.delta.as_deref().filter(|p| !p.is_empty()) {
        return run.install_delta(path);
    }
    if let Some(path) = options.from.as_deref().filter(|p| !p.is_empty()) {
        return run.install_bundle(path);
    }
    match &options.fetch {
        Some(fetch) => run.install_latest(&releases_url, &**fetch),
        None => run.install_latest(&releases_url, &default_fetch),
    }
}
