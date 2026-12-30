//! Stub for `src/verify.ts`.
//!
//! Types to port: LoadedBundle.

use crate::errors::EbbError;
use serde_json::Value;

/// TS: `loadBundle(bytes: Uint8Array, signatureJson: string, options: DataSourceOptions = {}): LoadedBundle`
pub fn load_bundle(
    _bytes: &[u8],
    _signature_json: &str,
    _options: Option<&Value>,
) -> Result<Value, EbbError> {
    todo!()
}

/// TS: `verify(bundle: Uint8Array | string | { bundle: Uint8Array | string; signature: string | Uint8Array }, signature?: string | Uint8Array, options?: DataSourceOptions): VerifiedDataBundle`
pub fn verify(
    _bundle: &Value,
    _signature: Option<&Value>,
    _options: Option<&Value>,
) -> Result<Value, EbbError> {
    todo!()
}
