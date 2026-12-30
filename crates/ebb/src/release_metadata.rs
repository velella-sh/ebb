//! Stub for `src/release-metadata.ts`.
//!
//! Types to port: ReleaseSource, ReleaseUsage, ReleaseRow, ReleaseMetadataOptions, ReleaseMetadataResult.

use crate::errors::EbbError;
use serde_json::Value;

/// TS: `daysBetween(from: string, to: string): number`
pub fn days_between(_from: &str, _to: &str) -> Result<f64, EbbError> {
    todo!()
}

/// TS: `releaseMetadata(purl: string, version: string, options: ReleaseMetadataOptions = {}): ReleaseMetadataResult`
pub fn release_metadata(
    _purl: &str,
    _version: &str,
    _options: Option<&Value>,
) -> Result<Value, EbbError> {
    todo!()
}
