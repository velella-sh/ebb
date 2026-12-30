//! Stub for `src/data-update/delta.ts`.
//!
//! Types to port: DataDeltaBase, DataDeltaTarget, DataDeltaOperation, DataDeltaManifest, DataDelta, DataDeltaError (an error: use EbbError or a local type), CreateDataDeltaOptions.
//!
//! Data to port: DATA_DELTA_SCHEMA_VERSION, MAX_DELTA_OPERATIONS, MAX_DELTA_OUTPUT_BYTES, MAX_DELTA_MEMORY_BYTES, LARGE_DELTA_MEMORY_BYTES.

use crate::errors::EbbError;
use serde_json::Value;

/// TS: `serializeDataDelta(delta: DataDelta): string`
pub fn serialize_data_delta(_delta: &Value) -> Result<String, EbbError> {
    todo!()
}

/// TS: `validateDataDeltaManifest(value: unknown, baseBytes: number, memoryBytes = MAX_DELTA_MEMORY_BYTES): DataDeltaManifest`
pub fn validate_data_delta_manifest(
    _value: &Value,
    _base_bytes: f64,
    _memory_bytes: Option<&Value>,
) -> Result<Value, EbbError> {
    todo!()
}

/// TS: `createDataDelta(baseBytes: Uint8Array, targetBytes: Uint8Array, options: CreateDataDeltaOptions): DataDelta | undefined`
pub fn create_data_delta(
    _base_bytes: &[u8],
    _target_bytes: &[u8],
    _options: &Value,
) -> Result<Option<Value>, EbbError> {
    todo!()
}

/// TS: `parseDataDelta(bytes: Uint8Array | string, memoryBytes = MAX_DELTA_MEMORY_BYTES): DataDelta`
pub fn parse_data_delta(_bytes: &Value, _memory_bytes: Option<&Value>) -> Result<Value, EbbError> {
    todo!()
}

/// TS: `deltaBaseMatches(delta: DataDelta, baseBytes: Uint8Array): boolean`
pub fn delta_base_matches(_delta: &Value, _base_bytes: &[u8]) -> Result<bool, EbbError> {
    todo!()
}

/// TS: `checkDeltaTargetSignature(delta: DataDelta, signatureBytes: Uint8Array, name?: string): void`
pub fn check_delta_target_signature(
    _delta: &Value,
    _signature_bytes: &[u8],
    _name: Option<&str>,
) -> Result<(), EbbError> {
    todo!()
}

/// TS: `reconstructDataDelta(delta: DataDelta, baseBytes: Uint8Array, memoryBytes = MAX_DELTA_MEMORY_BYTES): Uint8Array`
pub fn reconstruct_data_delta(
    _delta: &Value,
    _base_bytes: &[u8],
    _memory_bytes: Option<&Value>,
) -> Result<Vec<u8>, EbbError> {
    todo!()
}
