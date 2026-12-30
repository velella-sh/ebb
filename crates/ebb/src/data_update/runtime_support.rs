//! Ported from `src/data-update/runtime-support.ts`.

use serde_json::{Map, Value};

use crate::purl::js_cmp;

/// `{ runtimeSupport, stranded?, runtimeStatus }`, or `{}`. A later deadline cannot say which package is latest.
pub fn check_runtime_support(row: Option<&Value>, as_of: Option<&str>) -> Map<String, Value> {
    let mut result = Map::new();
    let Some(row) = row else { return result };
    let accessed = row["source"]["accessedAt"].as_str().unwrap_or_default();
    if as_of.is_some_and(|as_of| !as_of.is_empty() && js_cmp(accessed, as_of).is_gt()) {
        return result;
    }
    let lines = row["lines"].as_array().filter(|lines| !lines.is_empty());
    let constraint = row["constraint"].as_str().filter(|c| !c.is_empty());
    let status = match (constraint, lines) {
        (Some(_), Some(lines)) => {
            let later = |line: &Value| {
                js_cmp(line["deadline"].as_str().unwrap_or_default(), accessed).is_gt()
            };
            if lines.iter().any(later) {
                "compatible"
            } else {
                "stranded"
            }
        }
        _ => "no-data",
    };
    result.insert("runtimeSupport".to_owned(), row.clone());
    if status == "stranded" {
        result.insert("stranded".to_owned(), true.into());
    }
    result.insert("runtimeStatus".to_owned(), status.into());
    result
}
