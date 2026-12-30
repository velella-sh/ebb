//! Stub for `src/cache-paths.ts`.

use crate::errors::EbbError;
use serde_json::Value;

/// TS: `defaultCacheDirectory(env: NodeJS.ProcessEnv = process.env, platform: NodeJS.Platform = process.platform, home?: string): string`
pub fn default_cache_directory(
    _env: Option<&Value>,
    _platform: Option<&Value>,
    _home: Option<&str>,
) -> Result<String, EbbError> {
    todo!()
}
