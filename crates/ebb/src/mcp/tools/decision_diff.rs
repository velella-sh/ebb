//! Ported from `src/mcp/tools/decision_diff.ts`.

use serde_json::{Map, Value};

use super::{reply, text};
use crate::data_source::get_active_data_sync;
use crate::decision_diff::{DecisionDiffOptions, decision_diff, format_decision_diff_text};
use crate::errors::EbbError;
use crate::validate::js::stringify;

pub(super) fn call(args: &Map<String, Value>) -> Result<Value, EbbError> {
    let value = |key| text(args, key).unwrap_or_default();
    let snapshot = |key| Value::from(value(key));
    let result = decision_diff(&DecisionDiffOptions {
        purl: value("purl"),
        version: text(args, "version").filter(|version| !version.is_empty()),
        context: args.get("context"),
        from: value("from"),
        to: value("to"),
        from_snapshot: &snapshot("fromData"),
        to_snapshot: &snapshot("toData"),
        cache_directory: None,
    })?;
    let rendered = if value("format") == "json" {
        stringify(&result, 2)
    } else {
        format_decision_diff_text(&result)
    };
    let version = match &result["snapshots"]["to"]["version"] {
        // TypeScript leaves the key here, so the active version fills this place.
        Value::Null => {
            get_active_data_sync().map_or(Value::Null, |data| data.info.version.clone().into())
        }
        version => version.clone(),
    };
    let mut structured = result;
    structured["dataVersion"] = version;
    Ok(reply(rendered, structured))
}
