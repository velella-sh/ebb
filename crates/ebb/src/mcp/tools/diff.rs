//! Ported from `src/mcp/tools/diff.ts`.

use serde_json::{Map, Value, json};

use super::{reply, text, trimmed};
use crate::diff::{DiffOptions, diff, format_diff_markdown};
use crate::errors::EbbError;
use crate::validate::js::stringify;

pub(super) fn call(args: &Map<String, Value>) -> Result<Value, EbbError> {
    let given = |key| Some(trimmed(args, key)).filter(|value| !value.is_empty());
    let target = |key| given(key).map(Value::from);
    let options = DiffOptions {
        ecosystem: given("ecosystem").map(|name| vec![name.to_owned()]),
        since: given("since").map(str::to_owned),
        ..DiffOptions::default()
    };
    let format = text(args, "format").map_or("markdown".to_owned(), str::to_lowercase);
    let result = diff(target("from").as_ref(), target("to").as_ref(), &options)?;

    let summary = &result["summary"];
    let counts = json!({
        "added": summary["added"],
        "changed": summary["changed"],
        "removed": summary["removed"],
        "renamed": summary["renamed"],
        "total": summary["totalTo"],
    });
    let each = |key: &str, pick: fn(&Value) -> Value| -> Vec<Value> {
        result[key]
            .as_array()
            .into_iter()
            .flatten()
            .map(pick)
            .collect()
    };
    let id: fn(&Value) -> Value = |rule| rule["id"].clone();
    let changed = json!({
        "added": each("added", id),
        "changed": each("changed", id),
        "removed": each("removed", id),
        "renamed": each("renamed", |rule| json!({ "from": rule["fromId"], "to": rule["toId"] })),
    });
    let mut structured = result.clone();
    structured["dataVersion"] = result["to"]["version"].clone();
    structured["counts"] = counts;
    structured["changedRuleIds"] = changed;

    let rendered = if format == "json" {
        stringify(&result, 2)
    } else {
        format_diff_markdown(&result)
    };
    Ok(reply(rendered, structured))
}
