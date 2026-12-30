//! Stub for `src/chokepoints.ts`.
//!
//! Types to port: DependencyPathStep, OldLineDependency, OldLineIntroducer.

use crate::errors::EbbError;
use serde_json::Value;

/// TS: `oldLineIntroducers(root: TreeAtDateNode, lines: readonly ReleaseLineState[]): OldLineIntroducer[]`
pub fn old_line_introducers(_root: &Value, _lines: &[Value]) -> Result<Vec<Value>, EbbError> {
    todo!()
}
