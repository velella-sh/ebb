//! Stub for `src/cli/cache.ts`.
//!
//! Types to port: CacheCliOptions, CacheIo.

use crate::errors::EbbError;
use serde_json::Value;

/// TS: `looksLikeEbbCache(cacheDir: string, explicitEnv = Boolean(process.env.EBB_DATA_DIR)): boolean`
pub fn looks_like_ebb_cache(
    _cache_dir: &str,
    _explicit_env: Option<&Value>,
) -> Result<bool, EbbError> {
    todo!()
}

/// TS: `runCache(options: CacheCliOptions, io: CacheIo): number`
pub fn run_cache(
    _options: &Value,
    _io: &mut crate::cli::context::CliIo<'_>,
) -> Result<f64, EbbError> {
    todo!()
}
