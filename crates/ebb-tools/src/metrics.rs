//! Ported from `tools/metrics/header.ts`.

use crate::js::{self, re};
use crate::{Error, Result};
use serde_json::{Map, Value, json};

/// The header every metric file starts with; unknown provenance stays null.
pub fn metric(value: Value) -> Value {
    let data = match value {
        Value::Array(items) => Map::from_iter([("items".to_owned(), Value::Array(items))]),
        Value::Object(data) => data,
        _ => Map::new(),
    };
    let first = |names: &[&str]| {
        names
            .iter()
            .find_map(|name| data.get(*name).filter(|value| !value.is_null()))
            .and_then(Value::as_str)
    };
    let date = first(&["date", "fetchedAt", "asOf", "at", "observedAt", "checkedAt"])
        .filter(|date| js::test(re!(r"^\d{4}-\d{2}-\d{2}"), date));
    let revision = first(&["checkout", "revision"])
        .filter(|revision| js::test(re!(r"^[a-f0-9]{40}$"), revision));
    let mut out =
        json!({ "schemaVersion": "ebb.metrics.v1", "measuredAt": date, "commit": revision });
    for (key, value) in data {
        out[key] = value;
    }
    out
}

/// The entries of a metric list, bare or with a header.
pub fn metric_items(text: &str) -> Result<Vec<Value>> {
    let value = velella_ebb::validate::js::parse(text).map_err(|error| Error(error.message))?;
    let items = if value.is_array() {
        value
    } else {
        value.get("items").cloned().unwrap_or(Value::Null)
    };
    match items {
        Value::Array(items) => Ok(items),
        _ => Err(Error::new("Expected a metric list")),
    }
}
