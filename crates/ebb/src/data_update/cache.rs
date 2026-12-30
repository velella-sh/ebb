//! Stub for `src/data-update/cache.ts`.
//!
//! Data to port: PREVIOUS_FILE, RELEASES_ETAG_FILE.

use crate::errors::EbbError;
use serde_json::Value;

/// TS: `writeAtomically(path: string, content: string | Uint8Array): Promise<void>`
pub fn write_atomically(_path: &str, _content: &Value) -> Result<(), EbbError> {
    todo!()
}

/// TS: `assertCacheWritable(cache: string): Promise<void>`
pub fn assert_cache_writable(_cache: &str) -> Result<(), EbbError> {
    todo!()
}

/// TS: `prune(cache: string, keep: string): Promise<void>`
pub fn prune(_cache: &str, _keep: &str) -> Result<(), EbbError> {
    todo!()
}

/// TS: `stageBundle(directory: string, bytes: Uint8Array, signature: string): Promise<void>`
pub fn stage_bundle(_directory: &str, _bytes: &[u8], _signature: &str) -> Result<(), EbbError> {
    todo!()
}
