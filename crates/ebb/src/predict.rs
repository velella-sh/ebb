//! Stub for `src/predict.ts`.
//!
//! Types to port: PredictionEvidence, EolPrediction, PredictionTable.

use crate::errors::EbbError;
use serde_json::Value;

/// TS: `isDatedEnd(rule: RegistryV2Rule): boolean`
pub fn is_dated_end(_rule: &crate::types::registry::RegistryRule) -> Result<bool, EbbError> {
    todo!()
}

/// TS: `predictions(purl: string): EolPrediction[]`
pub fn predictions(_purl: &str) -> Result<Vec<Value>, EbbError> {
    todo!()
}

/// TS: `predictionForVersion(candidates: readonly EolPrediction[], dated: readonly RegistryV2Rule[], version: string): EolPrediction | null`
pub fn prediction_for_version(
    _candidates: &[Value],
    _dated: &[crate::types::registry::RegistryRule],
    _version: &str,
) -> Result<Option<Value>, EbbError> {
    todo!()
}

/// TS: `predictEol(purl: string, version: string): EolPrediction | null`
pub fn predict_eol(_purl: &str, _version: &str) -> Result<Option<Value>, EbbError> {
    todo!()
}
