//! Ported from `src/validate/issues.ts`. The validators are [`super::schema`].

use serde::Serialize;

use super::schema::SchemaError;

/// Field order is the order TypeScript serializes.
#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct Issue {
    pub id: String,
    pub pointer: String,
    pub message: String,
}

pub fn pointer_segment(value: &str) -> String {
    value.replace('~', "~0").replace('/', "~1")
}

pub fn error_pointer(error: &SchemaError) -> String {
    let key = [
        "missingProperty",
        "additionalProperty",
        "unevaluatedProperty",
    ]
    .iter()
    .find_map(|name| error.params.get(*name))
    .and_then(|key| key.as_str());
    match key {
        Some(key) => format!("{}/{}", error.instance_path, pointer_segment(key)),
        None => error.instance_path.clone(),
    }
}
