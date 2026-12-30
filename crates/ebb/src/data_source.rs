//! Stub for `src/data-source.ts`.
//!
//! Types to port: DataSourceKind, DataSourceInfo, ActiveData, DataSourceOptions, DataPinError (an error: use EbbError or a local type), VerifiedDataBundle.
//!
//! Data to port: BUNDLE_FILE, SIGNATURE_FILE, ACTIVE_FILE, REGISTRY_DIGEST_WIDTH.

use crate::errors::EbbError;
use serde_json::Value;

/// TS: `cachedBundleDirectory(cache: string, version: string): string`
pub fn cached_bundle_directory(_cache: &str, _version: &str) -> Result<String, EbbError> {
    todo!()
}

/// TS: `reviewedThrough(registries: Array<Record<string, unknown>>): string`
pub fn reviewed_through(_registries: &[Value]) -> Result<String, EbbError> {
    todo!()
}

/// TS: `verifyDataArtifact(bytes: Uint8Array, signatureJson: string, options: DataSourceOptions, uncompressed?: Uint8Array): VerifiedSigner`
pub fn verify_data_artifact(
    _bytes: &[u8],
    _signature_json: &str,
    _options: &Value,
    _uncompressed: Option<&[u8]>,
) -> Result<Value, EbbError> {
    todo!()
}

/// TS: `verifyDataBundle(bytes: Uint8Array, signatureJson: string, options: DataSourceOptions = {}): VerifiedDataBundle`
pub fn verify_data_bundle(
    _bytes: &[u8],
    _signature_json: &str,
    _options: Option<&Value>,
) -> Result<Value, EbbError> {
    todo!()
}

/// TS: `readPackedRoutes(): PackedRoutes`
pub fn read_packed_routes() -> Result<Value, EbbError> {
    todo!()
}

/// TS: `routeIdsDigest(ids: readonly string[])`
pub fn route_ids_digest(_ids: &[String]) -> Result<Value, EbbError> {
    todo!()
}

/// TS: `resolveActiveDataSync(options: DataSourceOptions = {}): ActiveData`
pub fn resolve_active_data_sync(_options: Option<&Value>) -> Result<Value, EbbError> {
    todo!()
}

/// TS: `resolveActiveData(options: DataSourceOptions = {}): Promise<ActiveData>`
pub fn resolve_active_data(_options: Option<&Value>) -> Result<Value, EbbError> {
    todo!()
}

/// TS: `hasLoadedBundledRule(id: string): boolean`
pub fn has_loaded_bundled_rule(_id: &str) -> Result<bool, EbbError> {
    todo!()
}

/// TS: `getActiveDataSync(): ActiveData`
pub fn get_active_data_sync() -> Result<Value, EbbError> {
    todo!()
}

/// TS: `getActiveData(): Promise<ActiveData>`
pub fn get_active_data() -> Result<Value, EbbError> {
    todo!()
}

/// TS: `configureActiveData(options: DataSourceOptions = {}): void`
pub fn configure_active_data(_options: Option<&Value>) -> Result<(), EbbError> {
    todo!()
}

/// TS: `loadDataFile(path: string): Promise<unknown>`
pub fn load_data_file(_path: &str) -> Result<Value, EbbError> {
    todo!()
}

/// TS: `loadDataFileSync(path: string): unknown`
pub fn load_data_file_sync(_path: &str) -> Result<Value, EbbError> {
    todo!()
}
