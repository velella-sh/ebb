//! Ported from `src/cli/format/`. Engine results are read as they are: nothing is reordered.

pub mod color;
pub mod maintenance;
pub mod markdown;
pub mod openmetrics;
pub mod sources;
pub mod text;
pub mod timeline;
pub mod versions;

use serde_json::Value;

use crate::registry::js_string;

/// `${value}`
pub(crate) fn show(value: &Value) -> String {
    js_string(Some(value))
}

/// A string field that JavaScript would call true.
pub(crate) fn present(value: &Value) -> Option<&str> {
    value.as_str().filter(|text| !text.is_empty())
}

pub(crate) fn text(value: &Value) -> &str {
    value.as_str().unwrap_or_default()
}

pub(crate) fn list(value: &Value) -> &[Value] {
    value.as_array().map_or(&[], Vec::as_slice)
}

/// A month-precision date is shown as its month.
pub(crate) fn dated(entry: &Value, key: &str) -> Option<String> {
    let date = present(&entry[key])?;
    Some(if entry["datePrecision"] == "month" {
        date.chars().take(7).collect()
    } else {
        date.to_owned()
    })
}

/// `daysLeft`, unless the date names only a month or there is none.
pub(crate) fn days_left(entry: &Value) -> Option<String> {
    let days = &entry["daysLeft"];
    (entry["datePrecision"] != "month" && !days.is_null()).then(|| show(days))
}

pub(crate) fn plural(count: &Value) -> &'static str {
    if count.as_f64() == Some(1.0) { "" } else { "s" }
}
