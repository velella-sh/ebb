//! Stub for `src/evidence-gates.ts`.
//!
//! Data to port: gateVersion, authorityTool, previousGateVersions, commonGates.

use crate::errors::EbbError;
use serde_json::Value;

/// TS: `evidenceGateNames(rule: { deadline?: unknown; releaseLineDeadlines?: unknown })`
pub fn evidence_gate_names(_rule: &Value) -> Result<Value, EbbError> {
    todo!()
}
