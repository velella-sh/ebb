//! Stub for `src/sbom/predictions.ts`.
//!
//! Types to port: PredictionWrite.

use crate::errors::EbbError;
use serde_json::Value;

/// TS: `predictionFor(identity: SbomRelease | undefined, customData: boolean, enabled: boolean | undefined): PredictionWrite`
pub fn prediction_for(
    _identity: Option<&Value>,
    _custom_data: bool,
    _enabled: Option<bool>,
) -> Result<Value, EbbError> {
    todo!()
}
