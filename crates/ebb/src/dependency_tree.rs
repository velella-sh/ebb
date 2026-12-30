//! Stub for `src/dependency-tree.ts`.
//!
//! Types to port: TreeAtDateOptions, TreeAtDateNode, TreeAtDateIssue, TreeAtDateResult.

pub mod cargo;
pub mod python;
pub mod semver_range;

use crate::errors::EbbError;
use serde_json::Value;

/// TS: `dependencyPurl(registry: string, name: string): string | undefined`
pub fn dependency_purl(_registry: &str, _name: &str) -> Result<Option<String>, EbbError> {
    todo!()
}

/// TS: `resolveTreeAtDate(graph: DependencyGraph, purl: string, options: TreeAtDateOptions): Promise<TreeAtDateResult>`
pub fn resolve_tree_at_date(
    _graph: &Value,
    _purl: &str,
    _options: &Value,
) -> Result<Value, EbbError> {
    todo!()
}
