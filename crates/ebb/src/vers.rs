//! Stub for `src/vers.ts`.
//!
//! Types to port: VersComparator, VersConstraint, VersRange, VersionScheme.

pub mod apk;
pub mod compile;
pub mod covers;
pub mod deb;
pub mod errors;
pub mod gem;
pub mod maven;
pub mod nuget;
pub mod pep440;
pub mod rpm;
pub mod schemes;
pub mod semver;

use crate::errors::EbbError;
use serde_json::Value;

/// TS: `registerVersionScheme(scheme: VersionScheme): void`
pub fn register_version_scheme(_scheme: &Value) -> Result<(), EbbError> {
    todo!()
}

/// TS: `versionScheme(name: string): VersionScheme`
pub fn version_scheme(_name: &str) -> Result<Value, EbbError> {
    todo!()
}

/// TS: `hasVersionScheme(name: string): boolean`
pub fn has_version_scheme(_name: &str) -> Result<bool, EbbError> {
    todo!()
}

/// TS: `parseVers(value: string): VersRange`
pub fn parse_vers(_value: &str) -> Result<Value, EbbError> {
    todo!()
}

/// TS: `parseVersLenient(value: string): VersRange`
pub fn parse_vers_lenient(_value: &str) -> Result<Value, EbbError> {
    todo!()
}

/// TS: `validateVersVersions(range: string | VersRange): void`
pub fn validate_vers_versions(_range: &Value) -> Result<(), EbbError> {
    todo!()
}

/// TS: `formatVers(range: VersRange): string`
pub fn format_vers(_range: &Value) -> Result<String, EbbError> {
    todo!()
}

/// TS: `normalizeVers(value: string): string`
pub fn normalize_vers(_value: &str) -> Result<String, EbbError> {
    todo!()
}

/// TS: `versContains(range: string | VersRange, version: string): boolean`
pub fn vers_contains(_range: &Value, _version: &str) -> Result<bool, EbbError> {
    todo!()
}
