//! Stub for `src/data-bundle.ts`.
//!
//! Types to port: DataBundleSchemaVersion, DataBundleFile, DataBundleManifest, DataBundle, DataBundleError (an error: use EbbError or a local type), BuildOptions, RollbackCheckTarget.
//!
//! Data to port: DATA_BUNDLE_V2_SCHEMA_VERSION, DATA_BUNDLE_SCHEMA_VERSION, SUPPORTED_BUNDLE_SCHEMA_VERSIONS, DATA_SIGNER, LEGACY_BUNDLE_BEFORE, REQUIRED_BUNDLE_PATHS.

use crate::errors::EbbError;
use serde_json::Value;

/// TS: `canonicalJson(value: unknown): string`
pub fn canonical_json(_value: &Value) -> Result<String, EbbError> {
    todo!()
}

/// TS: `sha256Hex(text: string | Uint8Array): string`
pub fn sha256_hex(_text: &Value) -> Result<String, EbbError> {
    todo!()
}

/// TS: `computeContentDigest(files: Array<{ path: string; sha256: string }>): string`
pub fn compute_content_digest(_files: &[Value]) -> Result<String, EbbError> {
    todo!()
}

/// TS: `bundleVersion(createdAt: string, revision?: number): string`
pub fn bundle_version(_created_at: &str, _revision: Option<f64>) -> Result<String, EbbError> {
    todo!()
}

/// TS: `buildDataBundle(options: BuildOptions): Promise<DataBundle>`
pub fn build_data_bundle(_options: &Value) -> Result<Value, EbbError> {
    todo!()
}

/// TS: `serializeDataBundle(bundle: DataBundle): string`
pub fn serialize_data_bundle(_bundle: &Value) -> Result<String, EbbError> {
    todo!()
}

/// TS: `compressBundle(bundle: DataBundle | string | Uint8Array): Uint8Array`
pub fn compress_bundle(_bundle: &Value) -> Result<Vec<u8>, EbbError> {
    todo!()
}

/// TS: `decompressBundle(data: Uint8Array | string): string`
pub fn decompress_bundle(_data: &Value) -> Result<String, EbbError> {
    todo!()
}

/// TS: `compareBundleVersions(left: string, right: string): number`
pub fn compare_bundle_versions(_left: &str, _right: &str) -> Result<f64, EbbError> {
    todo!()
}

/// TS: `checkRollbackGuard(current: RollbackCheckTarget, incoming: RollbackCheckTarget, allowDowngrade = false): { isRollback: boolean; reason?: string }`
pub fn check_rollback_guard(
    _current: &Value,
    _incoming: &Value,
    _allow_downgrade: Option<&Value>,
) -> Result<Value, EbbError> {
    todo!()
}

/// TS: `isLegacyBundle(manifest: Pick<DataBundleManifest, "minimumEbbVersion">): boolean`
pub fn is_legacy_bundle(_manifest: &Value) -> Result<bool, EbbError> {
    todo!()
}

/// TS: `normalizeLegacyBundle(bundle: DataBundle): { bundle: DataBundle; legacy: boolean; filled: number }`
pub fn normalize_legacy_bundle(_bundle: &Value) -> Result<Value, EbbError> {
    todo!()
}

/// TS: `dataBundleIntegrityProblems(bundle: DataBundle): string[]`
pub fn data_bundle_integrity_problems(_bundle: &Value) -> Result<Vec<String>, EbbError> {
    todo!()
}

/// TS: `dataBundleShapeProblems(value: unknown): string[]`
pub fn data_bundle_shape_problems(_value: &Value) -> Result<Vec<String>, EbbError> {
    todo!()
}
