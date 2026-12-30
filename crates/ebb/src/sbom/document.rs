//! Stub for `src/sbom/document.ts`.
//!
//! Types to port: JsonRecord.
//!
//! Data to port: profilePrefix, predictionProfile.

use crate::errors::EbbError;
use serde_json::Value;

/// TS: `isRecord(value: unknown): value is JsonRecord`
pub fn is_record(_value: &Value) -> bool {
    todo!()
}

/// TS: `records(value: unknown, name: string): JsonRecord[]`
pub fn records(_value: &Value, _name: &str) -> Result<Vec<Value>, EbbError> {
    todo!()
}

/// TS: `spdxHasType(node: JsonRecord, type: string): boolean`
pub fn spdx_has_type(_node: &Value, _type_: &str) -> Result<bool, EbbError> {
    todo!()
}

/// TS: `jsonLdRecords(value: unknown, key: string): JsonRecord[]`
pub fn json_ld_records(_value: &Value, _key: &str) -> Result<Vec<Value>, EbbError> {
    todo!()
}

/// TS: `spdxPackageIdentity(pkg: JsonRecord, spdx3: boolean): { purl: unknown; purlPath: (string | number)[]; version: unknown; versionPath: [string] }`
pub fn spdx_package_identity(_pkg: &Value, _spdx3: bool) -> Result<Value, EbbError> {
    todo!()
}

/// TS: `predictionStatement(prediction: EolPrediction): string`
pub fn prediction_statement(_prediction: &Value) -> Result<String, EbbError> {
    todo!()
}

/// TS: `isPredictionStatement(value: unknown): value is string`
pub fn is_prediction_statement(_value: &Value) -> bool {
    todo!()
}

/// TS: `predictionFromProperty(value: unknown): EolPrediction | undefined`
pub fn prediction_from_property(_value: &Value) -> Result<Option<Value>, EbbError> {
    todo!()
}

/// TS: `predictionFromStatement(value: unknown): EolPrediction | undefined`
pub fn prediction_from_statement(_value: &Value) -> Result<Option<Value>, EbbError> {
    todo!()
}
