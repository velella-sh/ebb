//! Stub for `src/cli/format/maintenance.ts`.

use crate::errors::EbbError;
use serde_json::Value;

/// TS: `maintenanceLines(evidence: readonly UnmaintainedEvidence[] = []): string[]`
pub fn maintenance_lines(_evidence: Option<&[Value]>) -> Result<Vec<String>, EbbError> {
    todo!()
}
