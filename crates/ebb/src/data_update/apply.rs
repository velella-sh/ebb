//! Ported from `src/data-update/apply.ts`.

use std::path::Path;

use indexmap::IndexMap;
use serde_json::{Value, json};

use super::cache::{
    PREVIOUS_FILE, RELEASES_ETAG_FILE, assert_cache_writable, prune, sort_versions, stage_bundle,
    version_directories, write_atomically,
};
use super::download::compare_bundle_versions;
use super::types::{
    DATA_UPDATE_SCHEMA_VERSION, DataRef, DataUpdateOptions, DataUpdateResult, RuleCount,
    RuleDeltaSummary, data_update_error, update_failed,
};
use super::verify::{AuthenticatedReleaseLog, assert_history_continues, write_verified_history};
use crate::cache_lock::{CacheLockOptions, io_error, with_cache_lock};
use crate::cache_paths::default_cache_directory;
use crate::data::load::BUNDLED_ECOSYSTEMS;
use crate::data::loader::DataLoader;
use crate::data_bundle::{RollbackCheckTarget, check_rollback_guard};
use crate::data_signature::VerifiedSigner;
use crate::data_source::{
    ACTIVE_FILE, ActiveData, DataSourceInfo, DataSourceOptions, VerifiedDataBundle,
    cached_bundle_directory, resolve_active_data_sync,
};
use crate::errors::{EbbError, EbbErrorCode};

fn is_rule_registry(path: &str) -> bool {
    !path.ends_with("-shas.json")
}

fn rules_by_registry<'a>(
    files: impl IntoIterator<Item = (&'a String, &'a Value)>,
) -> IndexMap<String, usize> {
    files
        .into_iter()
        .filter(|(path, _)| is_rule_registry(path))
        .map(|(path, content)| {
            let name = path.strip_prefix("registry/").unwrap_or(path);
            let name = name.strip_suffix(".json").unwrap_or(name);
            (
                name.to_owned(),
                content["rules"].as_array().map_or(0, Vec::len),
            )
        })
        .collect()
}

pub fn compute_rule_delta_summary(rules: &IndexMap<String, RuleCount>) -> RuleDeltaSummary {
    let total_before: usize = rules.values().filter_map(|count| count.before).sum();
    let total_after: usize = rules.values().map(|count| count.after).sum();
    RuleDeltaSummary {
        total_before,
        total_after,
        delta: total_after as i64 - total_before as i64,
    }
}

pub fn describe_source(info: &DataSourceInfo) -> DataRef {
    DataRef {
        source: info.source.to_owned(),
        version: info.version.clone(),
    }
}

/// Rules per registry before and after, for the registries of `files`.
pub fn rule_changes(
    before: &ActiveData,
    files: &serde_json::Map<String, Value>,
) -> Result<IndexMap<String, RuleCount>, EbbError> {
    let mut previous = Vec::new();
    for path in files.keys().filter(|path| is_rule_registry(path)) {
        previous.push((path.clone(), before.read(path)?));
    }
    let previous = rules_by_registry(previous.iter().map(|(path, content)| (path, &**content)));
    Ok(rules_by_registry(files)
        .into_iter()
        .map(|(name, after)| {
            let before = previous.get(&name).copied();
            (name, RuleCount { before, after })
        })
        .collect())
}

/// What the result says about the data's build.
struct UpdateStamp {
    created_at: Option<String>,
    content_digest: Option<String>,
    signer: Option<VerifiedSigner>,
}

fn result(
    status: &'static str,
    from: DataRef,
    to: DataRef,
    stamp: UpdateStamp,
    rules: IndexMap<String, RuleCount>,
    cache: &str,
) -> DataUpdateResult {
    DataUpdateResult {
        schema_version: DATA_UPDATE_SCHEMA_VERSION,
        status,
        from,
        to,
        created_at: stamp.created_at,
        content_digest: stamp.content_digest,
        signer: stamp.signer,
        summary: Some(compute_rule_delta_summary(&rules)),
        rules,
        cache_directory: cache.to_owned(),
        skipped: None,
    }
}

pub fn up_to_date_result(
    current: &DataSourceInfo,
    rules: IndexMap<String, RuleCount>,
    cache: &str,
    created_at: Option<String>,
    content_digest: Option<String>,
    signer: Option<VerifiedSigner>,
) -> DataUpdateResult {
    let stamp = UpdateStamp {
        created_at,
        content_digest,
        signer,
    };
    result(
        "up-to-date",
        describe_source(current),
        describe_source(current),
        stamp,
        rules,
        cache,
    )
}

/// Everything the update decided once the bundle is verified, before anything is written.
pub struct PendingUpdate {
    pub bytes: Vec<u8>,
    pub signature: String,
    pub verified: VerifiedDataBundle,
    pub rules: IndexMap<String, RuleCount>,
    pub cache: String,
    pub release_log: Option<AuthenticatedReleaseLog>,
    pub releases_etag: Option<String>,
}

fn read_only(cache: &str, error: EbbError) -> EbbError {
    if error.code != EbbErrorCode::CacheReadOnly {
        return error;
    }
    data_update_error(
        format!(
            "Cache directory \"{cache}\" is read-only. Cannot write updates to this directory."
        ),
        EbbErrorCode::CacheReadOnly,
        None,
    )
}

fn lock_options(timeout_ms: Option<u64>) -> CacheLockOptions {
    CacheLockOptions {
        timeout_ms,
        ..CacheLockOptions::default()
    }
}

fn marker(version: &str) -> String {
    format!("{}\n", json!({ "version": version }))
}

/// Decides what the verified bundle changes on disk, and reports it.
pub fn apply_update(
    pending: PendingUpdate,
    options: &DataUpdateOptions,
) -> Result<DataUpdateResult, EbbError> {
    let cache = pending.cache.clone();
    assert_cache_writable(&cache)?;
    with_cache_lock(
        &cache,
        || apply(pending, options),
        lock_options(options.lock_timeout_ms),
    )
    .map_err(|error| read_only(&cache, error))
}

fn apply(
    pending: PendingUpdate,
    options: &DataUpdateOptions,
) -> Result<DataUpdateResult, EbbError> {
    let PendingUpdate {
        bytes,
        signature,
        verified,
        rules,
        cache,
        release_log,
        releases_etag,
    } = pending;
    let current_before = resolve_active_data_sync(&options.source)?;
    let current = &current_before.info;
    let manifest = &verified.bundle["manifest"];
    let text = |key: &str| manifest[key].as_str().unwrap_or_default().to_owned();
    let (version, created_at, content_digest) =
        (text("version"), text("createdAt"), text("contentDigest"));
    let sequence = manifest["sequence"].as_f64();
    let data = Path::new(&cache).join("data");
    let directory = cached_bundle_directory(&cache, &version);
    // The etag only saves a later download.
    let remember_etag = || {
        if let Some(etag) = releases_etag.as_deref().filter(|e| !e.is_empty()) {
            let _ = write_atomically(&data.join(RELEASES_ETAG_FILE), format!("{etag}\n"));
        }
    };
    if let Some(log) = &release_log {
        assert_history_continues(&cache, log, &options.source)?;
    }

    if current.source == "cache"
        && current.content_digest.as_deref() == Some(content_digest.as_str())
        && (options.version.is_some() || sequence == current_before.sequence)
    {
        if let Some(log) = &release_log {
            write_verified_history(&cache, log)?;
        }
        remember_etag();
        return Ok(up_to_date_result(
            current,
            rules,
            &cache,
            current.created_at.clone(),
            current.content_digest.clone(),
            current.signer.clone(),
        ));
    }
    if options.version.is_some() {
        stage_bundle(&directory, &bytes, &signature)?;
        remember_etag();
        let stamp = UpdateStamp {
            created_at: Some(created_at),
            content_digest: Some(content_digest),
            signer: Some(verified.signer.clone()),
        };
        let to = DataRef {
            source: "pinned".to_owned(),
            version,
        };
        return Ok(result(
            "downloaded",
            describe_source(current),
            to,
            stamp,
            rules,
            &cache,
        ));
    }
    // The installed release already carries data at least this new.
    if current.source == "bundled"
        && created_at.get(..10).unwrap_or(&created_at) <= current.reviewed_through.as_str()
    {
        remember_etag();
        return Ok(up_to_date_result(current, rules, &cache, None, None, None));
    }
    if current.source == "cache" && !options.allow_downgrade {
        let refused = check_rollback_guard(
            &RollbackCheckTarget {
                version: current.version.clone(),
                created_at: current.created_at.clone(),
                sequence: current_before.sequence,
            },
            &RollbackCheckTarget {
                version: version.clone(),
                created_at: Some(created_at),
                sequence,
            },
            false,
        );
        if let Some(reason) = refused {
            return Err(update_failed(format!(
                "Refusing data bundle {version}: {reason} A replayed older bundle would roll the rules back."
            )));
        }
    }

    // Preserve the previous active version before switching.
    if current.source == "cache" && current.version != version {
        // The directory might not be created yet.
        let _ = write_atomically(&data.join(PREVIOUS_FILE), marker(&current.version));
    }

    stage_bundle(&directory, &bytes, &signature)?;
    if let Some(log) = &release_log {
        write_verified_history(&cache, log)?;
    }
    write_atomically(&data.join(ACTIVE_FILE), marker(&version))?;
    remember_etag();
    prune(&cache, &version)?;

    let after = resolve_active_data_sync(&options.source)?.info;
    let stamp = UpdateStamp {
        created_at: after.created_at.clone(),
        content_digest: after.content_digest.clone(),
        signer: after.signer.clone().or(Some(verified.signer.clone())),
    };
    Ok(result(
        "updated",
        describe_source(current),
        describe_source(&after),
        stamp,
        rules,
        &cache,
    ))
}

/// Rolls back to the previous cached version, or to the bundled data.
pub fn rollback(
    options: &DataSourceOptions,
    lock_timeout_ms: Option<u64>,
) -> Result<DataUpdateResult, EbbError> {
    let cache = options
        .cache_directory
        .clone()
        .unwrap_or_else(default_cache_directory);
    assert_cache_writable(&cache)?;
    with_cache_lock(
        &cache,
        || roll_back(options, &cache),
        lock_options(lock_timeout_ms),
    )
    .map_err(|error| read_only(&cache, error))
}

fn roll_back(options: &DataSourceOptions, cache: &str) -> Result<DataUpdateResult, EbbError> {
    let current = resolve_active_data_sync(options)?;
    if current.info.source != "cache" {
        return Err(update_failed(format!(
            "Cannot roll back: active data is {} ({}), not a downloaded update.",
            current.info.source, current.info.version
        )));
    }
    let data = Path::new(cache).join("data");
    let previous_file = data.join(PREVIOUS_FILE);
    let mut previous = std::fs::read(&previous_file)
        .ok()
        .and_then(|raw| serde_json::from_str::<Value>(&String::from_utf8_lossy(&raw)).ok())
        .and_then(|parsed| parsed["version"].as_str().map(str::to_owned));
    if previous.as_deref().is_none_or(str::is_empty) {
        let mut older: Vec<String> = version_directories(cache)
            .unwrap_or_default()
            .into_iter()
            .filter(|name| compare_bundle_versions(name, &current.info.version) < 0.0)
            .collect();
        sort_versions(&mut older);
        previous = older.pop().or(previous);
    }

    let active_file = data.join(ACTIVE_FILE);
    let remove = |path: &Path| match std::fs::remove_file(path) {
        Err(error) if error.kind() != std::io::ErrorKind::NotFound => Err(io_error(error)),
        _ => Ok(()),
    };
    match previous.as_deref().filter(|p| !p.is_empty()) {
        Some(previous) => {
            write_atomically(&active_file, marker(previous))?;
            let _ = remove(&previous_file);
        }
        None => {
            let _ = remove(&active_file).and_then(|()| remove(&previous_file));
        }
    }

    let after = resolve_active_data_sync(options)?;
    let files: serde_json::Map<String, Value> = BUNDLED_ECOSYSTEMS
        .iter()
        .filter_map(|ecosystem| {
            let path = format!("registry/{ecosystem}.json");
            // Not every dataset has every registry.
            let content = after.read(&path).ok()?;
            Some((path, (*content).clone()))
        })
        .collect();
    let rules = rule_changes(&current, &files)?;
    let stamp = UpdateStamp {
        created_at: after.info.created_at.clone(),
        content_digest: after.info.content_digest.clone(),
        signer: after.info.signer.clone(),
    };
    Ok(result(
        "rolled-back",
        describe_source(&current.info),
        describe_source(&after.info),
        stamp,
        rules,
        cache,
    ))
}
