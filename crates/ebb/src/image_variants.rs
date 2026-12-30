//! Ported from `src/image-variants.ts`. Results stay `Value` so their keys keep the order of the table.
//!
//! shortcut: the tables are embedded from the repository root, so the crate cannot be packaged alone yet;
//! package E2 owns embedding data.

use serde_json::{Map, Value, json};
use std::sync::LazyLock;

fn rows(table: &str) -> Vec<Value> {
    let mut table: Value = serde_json::from_str(table).expect("a bundled table is JSON");
    serde_json::from_value(table["rows"].take()).expect("a bundled table has rows")
}

static VARIANTS: LazyLock<Vec<Value>> =
    LazyLock::new(|| rows(include_str!("../../../registry/tables/image-variants.json")));
static CODENAMES: LazyLock<Vec<Value>> =
    LazyLock::new(|| rows(include_str!("../../../registry/tables/codenames.json")));

fn unknown() -> Value {
    json!({ "status": "unknown" })
}

/// Resolve an exact tag of an unqualified official image PURL.
pub fn base_image_of(purl: &str, tag: &str) -> Value {
    let (name, digest) = match tag.split_once('@') {
        Some((name, digest)) => (name, Some(digest)),
        None => (tag, None),
    };
    let key = format!("{purl}@{name}");
    // TypeScript builds a map, so the last row of a key wins.
    let Some(row) = VARIANTS.iter().rev().find(|row| {
        let text = |field: &str| row[field].as_str().unwrap_or_default();
        format!("{}@{}", text("imagePurl"), text("tag")) == key
    }) else {
        return unknown();
    };
    let evidence = digest.and_then(|digest| {
        row["digests"]
            .as_array()?
            .iter()
            .find(|entry| entry["digest"] == digest)
    });
    if digest.is_some() && evidence.is_none() {
        return unknown();
    }
    let mut result = Map::new();
    result.insert("status".to_owned(), "known".into());
    result.extend(row["baseOs"].as_object().cloned().unwrap_or_default());
    result.insert("source".to_owned(), row["source"].clone());
    if let Some(evidence) = evidence {
        result.insert("digestEvidence".to_owned(), evidence.clone());
    }
    Value::Object(result)
}

/// The codenames recorded for a release family.
pub fn codenames_of(family: &str) -> Vec<&'static Value> {
    CODENAMES
        .iter()
        .filter(|row| row["family"] == family)
        .collect()
}

/// Look up a release codename within one family.
pub fn codename(family: &str, name: &str) -> Option<&'static Value> {
    let name = name.to_lowercase();
    codenames_of(family)
        .into_iter()
        .find(|row| row["codename"] == name.as_str())
}

/// The vendor-sourced successor of a base distribution codename.
pub fn next_codename(family: &str, name: &str) -> Value {
    let Some(row) = codename(family, name) else {
        return unknown();
    };
    let Some(successor) = row["successor"].as_object() else {
        return unknown();
    };
    let mut result = Map::new();
    result.insert("status".to_owned(), "known".into());
    result.insert("family".to_owned(), family.into());
    result.insert("from".to_owned(), row["codename"].clone());
    result.extend(successor.clone());
    Value::Object(result)
}
