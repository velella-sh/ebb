//! Ported from `src/release-metadata.ts`.

use std::collections::HashMap;
use std::sync::LazyLock;

use serde_json::{Map, Value};

use crate::data::bundled_data::bundled_text;
use crate::errors::{EbbError, EbbErrorCode};
use crate::registry::day_number;

/// Whole days between two UTC calendar days; negative when `to` is before `from`.
pub fn days_between(from: &str, to: &str) -> Option<i64> {
    Some(day_number(to)? - day_number(from)?)
}

fn table() -> &'static HashMap<String, Value> {
    static ROWS: LazyLock<HashMap<String, Value>> = LazyLock::new(|| {
        let text = bundled_text("registry/tables/release-metadata.json")
            .expect("build.rs embeds the table");
        let mut table: Value = serde_json::from_str(&text).expect("a bundled table is JSON");
        let rows: Vec<Value> =
            serde_json::from_value(table["rows"].take()).expect("a bundled table has rows");
        rows.into_iter()
            .map(|row| (row["purl"].as_str().unwrap_or_default().to_owned(), row))
            .collect()
    });
    &ROWS
}

/// Release date, age and optional usage for one version; `{ status: "unknown" }` when the table has none.
pub fn release_metadata(purl: &str, version: &str, as_of: Option<&str>) -> Result<Value, EbbError> {
    let as_of = as_of.map_or_else(
        || chrono::Utc::now().format("%Y-%m-%d").to_string(),
        str::to_owned,
    );
    if day_number(&as_of).is_none() {
        return Err(EbbError::plain(
            EbbErrorCode::Internal,
            format!("asOf must be a YYYY-MM-DD calendar day, received \"{as_of}\"."),
        ));
    }
    let mut result = Map::new();
    let row = table().get(&purl.to_lowercase());
    let release = row.and_then(|row| {
        row["releases"]
            .as_array()?
            .iter()
            .find(|entry| entry["version"] == version)
    });
    let (Some(row), Some(release)) = (row, release) else {
        result.insert("status".to_owned(), "unknown".into());
        return Ok(Value::Object(result));
    };
    let released = release["releasedAt"].as_str().unwrap_or_default();
    let age = days_between(released, &as_of).filter(|age| *age >= 0);
    for (key, value) in [
        ("status", "known".into()),
        ("purl", row["purl"].clone()),
        ("version", version.into()),
        ("releasedAt", released.into()),
        ("asOf", as_of.as_str().into()),
        ("ageDays", age.map_or(Value::Null, Value::from)),
        ("source", row["source"].clone()),
    ] {
        result.insert(key.to_owned(), value);
    }
    if let Some(usage) = row.get("usage") {
        result.insert("usage".to_owned(), usage.clone());
    }
    Ok(Value::Object(result))
}
