//! Ported from `src/data-update/cache.ts`.

use std::path::Path;
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::{SystemTime, UNIX_EPOCH};

use super::download::compare_bundle_versions;
use super::types::data_update_error;
use crate::cache_lock::io_error;
use crate::data_source::{BUNDLE_FILE, SIGNATURE_FILE};
use crate::errors::{EbbError, EbbErrorCode};

pub const PREVIOUS_FILE: &str = "previous.json";
pub const RELEASES_ETAG_FILE: &str = "releases-etag.txt";

const KEEP_VERSIONS: usize = 3;

/// A name no other writer uses.
fn unique(path: &Path, extension: &str) -> std::path::PathBuf {
    static COUNTER: AtomicU64 = AtomicU64::new(0);
    let time = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_or(0, |d| d.as_millis());
    let mut name = path.as_os_str().to_owned();
    name.push(format!(
        ".{}.{time}.{}.{extension}",
        std::process::id(),
        COUNTER.fetch_add(1, Ordering::Relaxed)
    ));
    name.into()
}

pub fn write_atomically(path: &Path, content: impl AsRef<[u8]>) -> Result<(), EbbError> {
    let temporary = unique(path, "tmp");
    let written =
        std::fs::write(&temporary, content).and_then(|()| std::fs::rename(&temporary, path));
    written.map_err(|error| {
        let _ = std::fs::remove_file(&temporary);
        io_error(error)
    })
}

fn read_only(cache: &str) -> EbbError {
    data_update_error(
        format!(
            "Cache directory \"{cache}\" is read-only. Cannot write updates to this directory."
        ),
        EbbErrorCode::CacheReadOnly,
        None,
    )
}

/// Fails when the nearest existing ancestor of `cache/data` cannot be written.
pub fn assert_cache_writable(cache: &str) -> Result<(), EbbError> {
    let mut target = Path::new(cache).join("data");
    loop {
        match std::fs::metadata(&target) {
            Ok(found) if found.is_dir() => {
                // Without `access(2)`, the way to know is to write.
                let probe = unique(&target.join(".probe"), "tmp");
                return match std::fs::File::create_new(&probe) {
                    Ok(_) => std::fs::remove_file(probe).map_err(io_error),
                    Err(error) => match io_error(error) {
                        error if error.code == EbbErrorCode::CacheReadOnly => Err(read_only(cache)),
                        error => Err(error),
                    },
                };
            }
            Ok(_) => return Ok(()),
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => {
                if !target.pop() || target.as_os_str().is_empty() {
                    return Ok(());
                }
            }
            Err(error) => {
                return Err(match io_error(error) {
                    error if error.code == EbbErrorCode::CacheReadOnly => read_only(cache),
                    error => error,
                });
            }
        }
    }
}

fn remove_directory(path: &Path) -> Result<(), EbbError> {
    match std::fs::remove_dir_all(path) {
        Err(error) if error.kind() != std::io::ErrorKind::NotFound => Err(io_error(error)),
        _ => Ok(()),
    }
}

/// The names of the version directories of the cache.
pub(crate) fn version_directories(cache: &str) -> std::io::Result<Vec<String>> {
    Ok(std::fs::read_dir(Path::new(cache).join("data"))?
        .filter_map(Result::ok)
        .filter(|entry| entry.file_type().is_ok_and(|kind| kind.is_dir()))
        .filter_map(|entry| entry.file_name().into_string().ok())
        .filter(|name| crate::data_status::is_version_prefix(name))
        .collect())
}

pub(crate) fn sort_versions(versions: &mut [String]) {
    versions.sort_by(|a, b| compare_bundle_versions(a, b).total_cmp(&0.0));
}

/// Keeps `keep` and the two newest other versions.
pub fn prune(cache: &str, keep: &str) -> Result<(), EbbError> {
    let whole = |name: &str| {
        name.len() == 10
            || name[10..]
                .strip_prefix('.')
                .is_some_and(|n| !n.is_empty() && n.bytes().all(|b| b.is_ascii_digit()))
    };
    let mut stale: Vec<String> = version_directories(cache)
        .map_err(io_error)?
        .into_iter()
        .filter(|name| whole(name) && name != keep)
        .collect();
    sort_versions(&mut stale);
    stale.reverse();
    for name in stale.iter().skip(KEEP_VERSIONS - 1) {
        remove_directory(&Path::new(cache).join("data").join(name))?;
    }
    Ok(())
}

/// Replaces the bundle directory with the verified files, all at once.
pub fn stage_bundle(directory: &Path, bytes: &[u8], signature: &str) -> Result<(), EbbError> {
    let staging = unique(directory, "new");
    remove_directory(&staging)?;
    std::fs::create_dir_all(&staging).map_err(io_error)?;
    let staged = (|| {
        std::fs::write(staging.join(BUNDLE_FILE), bytes).map_err(io_error)?;
        std::fs::write(staging.join(SIGNATURE_FILE), signature).map_err(io_error)?;
        remove_directory(directory)?;
        std::fs::rename(&staging, directory).map_err(io_error)
    })();
    staged.inspect_err(|_| {
        let _ = std::fs::remove_dir_all(&staging);
    })
}
