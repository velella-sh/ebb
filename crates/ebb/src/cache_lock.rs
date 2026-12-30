//! Stub for `src/cache-lock.ts`.
//!
//! Types to port: CacheLockError (an error: use EbbError or a local type), CacheLockOptions.

use crate::errors::EbbError;
use serde_json::Value;

/// TS: `cacheLockPath(cacheDirectory: string): string`
pub fn cache_lock_path(_cache_directory: &str) -> Result<String, EbbError> {
    todo!()
}

/// TS: `withCacheLock(cacheDirectory: string, action: () => Promise<T>, options: CacheLockOptions = {}): Promise<T>`
pub fn with_cache_lock(
    _cache_directory: &str,
    _action: &Value,
    _options: Option<&Value>,
) -> Result<Value, EbbError> {
    todo!()
}
