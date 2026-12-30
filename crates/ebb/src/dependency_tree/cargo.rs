//! Stub for `src/dependency-tree/cargo.ts`.
//!
//! Types to port: CargoEdge.

use crate::errors::EbbError;
use serde_json::Value;

/// TS: `cargoRequest(data: CargoFeatureData, requested: readonly string[]): string[]`
pub fn cargo_request(_data: &Value, _requested: &[String]) -> Result<Vec<String>, EbbError> {
    todo!()
}

/// TS: `cargoEdges(data: CargoFeatureData, requested: Iterable<string>): CargoEdge[]`
pub fn cargo_edges(_data: &Value, _requested: &[String]) -> Result<Vec<Value>, EbbError> {
    todo!()
}
