//! Stub for `src/data-update/verify.ts`.
//!
//! Types to port: AuthenticatedReleaseLog.

use crate::errors::EbbError;
use serde_json::Value;

/// TS: `verifyRelease(latest: LatestRelease, bytes: Uint8Array, signature: string, options: DataUpdateOptions): VerifiedDataBundle`
pub fn verify_release(
    _latest: &Value,
    _bytes: &[u8],
    _signature: &str,
    _options: &Value,
) -> Result<Value, EbbError> {
    todo!()
}

/// TS: `authenticateReleaseLog(bytes: Uint8Array, signature: string, options: DataSourceOptions): AuthenticatedReleaseLog`
pub fn authenticate_release_log(
    _bytes: &[u8],
    _signature: &str,
    _options: &Value,
) -> Result<Value, EbbError> {
    todo!()
}

/// TS: `readOptionalFile(path: string): Promise<Buffer | undefined>`
pub fn read_optional_file(_path: &str) -> Result<Option<Vec<u8>>, EbbError> {
    todo!()
}

/// TS: `assertHistoryContinues(cache: string, incoming: AuthenticatedReleaseLog, options: DataSourceOptions)`
pub fn assert_history_continues(
    _cache: &str,
    _incoming: &Value,
    _options: &Value,
) -> Result<Value, EbbError> {
    todo!()
}

/// TS: `writeVerifiedHistory(cache: string, history: AuthenticatedReleaseLog): Promise<void>`
pub fn write_verified_history(_cache: &str, _history: &Value) -> Result<(), EbbError> {
    todo!()
}
