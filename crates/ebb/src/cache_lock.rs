//! Ported from `src/cache-lock.ts`.

use std::io::Write as _;
use std::path::{Path, PathBuf};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

use serde_json::Value;

use crate::errors::{EbbError, EbbErrorCode};

/// TypeScript's `CacheLockError`.
pub fn cache_lock_error(message: &str, step: &str) -> EbbError {
    let mut error = EbbError::plain(
        EbbErrorCode::DataUpdateFailed,
        format!("{message} Suggested next step: {step}"),
    );
    error.suggested_step = Some(step.to_owned());
    error
}

/// A file system failure, keeping read-only directories apart so `apply` can report them.
pub(crate) fn io_error(error: std::io::Error) -> EbbError {
    use std::io::ErrorKind::{PermissionDenied, ReadOnlyFilesystem};
    if matches!(error.kind(), PermissionDenied | ReadOnlyFilesystem) {
        EbbError::plain(EbbErrorCode::CacheReadOnly, error.to_string())
    } else {
        error.into()
    }
}

#[derive(Clone, Copy, Debug, Default)]
pub struct CacheLockOptions {
    pub timeout_ms: Option<u64>,
    pub stale_ms: Option<u64>,
    pub poll_interval_ms: Option<u64>,
}

pub fn cache_lock_path(cache_directory: &str) -> PathBuf {
    Path::new(cache_directory).join("data").join(".lock")
}

/// Whether the lock is older than `stale`, by its file time or the time written in it.
fn is_stale(path: &Path, stale: Duration) -> std::io::Result<bool> {
    let modified = std::fs::metadata(path)?.modified()?;
    if modified.elapsed().is_ok_and(|age| age > stale) {
        return Ok(true);
    }
    let parsed: Option<Value> = std::fs::read_to_string(path)
        .ok()
        .and_then(|raw| serde_json::from_str(&raw).ok());
    let Some(parsed) = parsed else {
        return Ok(false);
    };
    let time = parsed["timeMs"].as_f64().or_else(|| {
        let created = parsed["createdAt"].as_str()?;
        let created = chrono::DateTime::parse_from_rfc3339(created).ok()?;
        Some(created.timestamp_millis() as f64)
    });
    let now = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_or(0, |d| d.as_millis()) as f64;
    Ok(time.is_some_and(|time| now - time > stale.as_millis() as f64))
}

struct Lock(PathBuf);

impl Drop for Lock {
    fn drop(&mut self) {
        // A lock that cannot be removed goes stale on its own.
        let _ = std::fs::remove_file(&self.0);
    }
}

fn acquire(cache_directory: &str, options: CacheLockOptions) -> Result<Lock, EbbError> {
    let path = cache_lock_path(cache_directory);
    let timeout = Duration::from_millis(options.timeout_ms.unwrap_or(5000));
    let stale = Duration::from_millis(options.stale_ms.unwrap_or(10 * 60 * 1000));
    let poll = Duration::from_millis(options.poll_interval_ms.unwrap_or(50));
    if let Some(parent) = path.parent() {
        std::fs::create_dir_all(parent).map_err(io_error)?;
    }
    let start = Instant::now();
    loop {
        match std::fs::File::create_new(&path) {
            Ok(mut file) => {
                let now = chrono::Utc::now();
                let payload = format!(
                    "{{\"pid\":{},\"createdAt\":\"{}\",\"timeMs\":{}}}",
                    std::process::id(),
                    now.to_rfc3339_opts(chrono::SecondsFormat::Millis, true),
                    now.timestamp_millis()
                );
                let lock = Lock(path.clone());
                file.write_all(payload.as_bytes()).map_err(io_error)?;
                return Ok(lock);
            }
            Err(error) if error.kind() == std::io::ErrorKind::AlreadyExists => {}
            Err(error) => return Err(io_error(error)),
        }
        match is_stale(&path, stale) {
            // The file disappeared between open and stat.
            Err(_) => continue,
            Ok(true) => {
                if std::fs::remove_file(&path).is_ok() {
                    continue;
                }
            }
            Ok(false) => {}
        }
        let elapsed = start.elapsed();
        if elapsed >= timeout {
            return Err(cache_lock_error(
                &format!(
                    "Could not acquire cache lock for \"{cache_directory}\": update in progress."
                ),
                &format!(
                    "Another update is running or an active lock exists at \"{}\".",
                    path.display()
                ),
            ));
        }
        std::thread::sleep(poll.min(timeout - elapsed));
    }
}

/// Runs an action while holding the cache lock.
pub fn with_cache_lock<T>(
    cache_directory: &str,
    action: impl FnOnce() -> Result<T, EbbError>,
    options: CacheLockOptions,
) -> Result<T, EbbError> {
    let _lock = acquire(cache_directory, options)?;
    action()
}
