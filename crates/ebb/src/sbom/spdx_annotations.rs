//! Stub for `src/sbom/spdx-annotations.ts`.

use crate::errors::EbbError;
use serde_json::Value;

/// TS: `annotateSpdx2(pkg: JsonRecord, evidence: Evidence[], unmaintained: UnmaintainedEvidence[], timestamp: string): void`
pub fn annotate_spdx2(
    _pkg: &Value,
    _evidence: &[Value],
    _unmaintained: &[Value],
    _timestamp: &str,
) -> Result<(), EbbError> {
    todo!()
}

/// TS: `annotatePredictionSpdx2(pkg: JsonRecord, prediction: PredictionWrite, timestamp: string): void`
pub fn annotate_prediction_spdx2(
    _pkg: &Value,
    _prediction: &Value,
    _timestamp: &str,
) -> Result<(), EbbError> {
    todo!()
}

/// TS: `spdx3Annotations(graph: JsonRecord[], version: string, timestamp: string, predictions = false)`
pub fn spdx3_annotations(
    _graph: &[Value],
    _version: &str,
    _timestamp: &str,
    _predictions: Option<&Value>,
) -> Result<Value, EbbError> {
    todo!()
}
