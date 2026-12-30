//! Stub for `src/pick-version.ts`.
//!
//! Types to port: ReleaseLineStatus, ReleaseLine, VersionRecommendation, SupportedVersionsOptions, SupportedVersionsResult.

use crate::errors::EbbError;
use serde_json::Value;

/// TS: `supportedVersions(purlOrName: string, options?: SupportedVersionsOptions): SupportedVersionsResult`
pub fn supported_versions(
    _purl_or_name: &str,
    _options: Option<&Value>,
) -> Result<Value, EbbError> {
    todo!()
}
