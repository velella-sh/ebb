//! Stub for `src/dependency-graph.ts`.
//!
//! Types to port: LineDependencies, CargoFeatureData, DependencyRelease, DependencyGraphSource, DependencyGraph.
//!
//! Data to port: dependencyGraphLimits.

use crate::errors::EbbError;
use serde_json::Value;

/// TS: `isDependencyRecord(key: unknown, version: unknown, requirements: unknown): requirements is LineDependencies["requirements"]`
pub fn is_dependency_record(_key: &Value, _version: &Value, _requirements: &Value) -> bool {
    todo!()
}

/// TS: `isDependencyHistory(value: unknown): value is DependencyRelease[]`
pub fn is_dependency_history(_value: &Value) -> bool {
    todo!()
}

/// TS: `openDependencyGraph(source: DependencyGraphSource): Promise<DependencyGraph>`
pub fn open_dependency_graph(_source: &Value) -> Result<Value, EbbError> {
    todo!()
}
