//! Ported from `src/check-all-core.ts`.

use std::collections::HashMap;

use serde_json::{Map, Value, json};

use crate::check_core::{CheckOptions, check};
use crate::errors::{EbbError, EbbErrorCode, docs_link};
use crate::types::result::CheckAllItem;

pub fn is_check_all_error(entry: &Value) -> bool {
    entry["status"] == "error"
}

/// An error TypeScript does not throw as an `EbbError` is a `CheckError` or `check-failed`.
fn classify(error: &EbbError) -> &str {
    let code = EbbErrorCode::Internal;
    if error.code != code || error.message.ends_with(&docs_link(code)) {
        error.code.as_str()
    } else if error.message.starts_with("Ambiguous product name ") {
        "ambiguous-product"
    } else if error.message.starts_with("Unknown product ") {
        "unknown-product"
    } else {
        "check-failed"
    }
}

fn counts(keys: &[&str]) -> Map<String, Value> {
    keys.iter()
        .map(|key| ((*key).to_owned(), 0.into()))
        .collect()
}

fn add(counts: &mut Map<String, Value>, key: &Value) {
    if let Some(count) = key.as_str().and_then(|key| counts.get_mut(key)) {
        *count = (count.as_u64().unwrap_or_default() + 1).into();
    }
}

/// A result, or an error's `(code, message)`.
type Outcome = Result<Value, (String, String)>;

/// `{ results, summary }` in input order; identical pairs are evaluated once.
pub fn check_all_with(
    items: &[CheckAllItem],
    mut evaluate: impl FnMut(&str, &str) -> Result<Value, EbbError>,
) -> Value {
    let mut cache: HashMap<(&str, &str), Outcome> = HashMap::new();
    let mut by_status = counts(&[
        "ok",
        "deprecated",
        "unsupported",
        "end-of-life",
        "removed",
        "scheduled",
        "no-data",
    ]);
    let mut by_event = counts(&[
        "deprecated",
        "unsupported",
        "end-of-life",
        "removed",
        "scheduled",
    ]);
    let mut errors = 0;
    let mut results = Vec::with_capacity(items.len());
    for (index, item) in items.iter().enumerate() {
        let outcome = cache.entry((&item.purl, &item.version)).or_insert_with(|| {
            evaluate(&item.purl, &item.version)
                .map_err(|error| (classify(&error).to_owned(), error.message))
        });
        match outcome {
            Ok(result) => {
                add(&mut by_status, &result["status"]);
                for found in result["matches"].as_array().into_iter().flatten() {
                    add(&mut by_event, &found["event"]);
                }
                results.push(result.clone());
            }
            Err((code, message)) => {
                errors += 1;
                results.push(json!({
                    "status": "error", "index": index, "code": code, "message": message,
                }));
            }
        }
    }
    json!({
        "results": results,
        "summary": {
            "total": items.len(),
            "byStatus": by_status,
            "byEvent": by_event,
            "errors": errors,
        },
    })
}

/// Judges each item with [`check`].
pub fn check_all(items: &[CheckAllItem], options: &CheckOptions) -> Value {
    check_all_with(items, |purl, version| check(purl, Some(version), options))
}
