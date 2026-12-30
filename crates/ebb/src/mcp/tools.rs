//! Modules of `src/mcp/tools/`.

pub mod check;
pub mod check_all;
pub mod check_install;
pub mod decision_diff;
pub mod diff;
pub mod first_clean_version;
pub mod pick_version;
pub mod predict;
pub mod replacement;
pub mod runtime_support;
pub mod sources;
pub mod timeline;
pub mod upcoming;

use serde_json::{Map, Value, json};

use super::types::ToolHandler;
use crate::errors::{EbbError, EbbErrorCode};
use crate::purl::js_trim;
use crate::registry::is_iso_date;
use crate::validate::js::stringify;

pub(crate) fn handler(name: &str) -> Option<ToolHandler> {
    Some(match name {
        "check" => Box::new(check::call),
        "check_all" => Box::new(check_all::call),
        "check_install" => Box::new(check_install::call),
        "diff" => Box::new(diff::call),
        "decision_diff" => Box::new(decision_diff::call),
        "replacement_for" => Box::new(replacement::call),
        "runtime_support" => Box::new(runtime_support::call),
        "sources_of" => Box::new(sources::call),
        "pick_version" => Box::new(pick_version::call),
        "predict_eol" => Box::new(predict::call),
        "upcoming" => Box::new(upcoming::call),
        "timeline" => Box::new(timeline::call),
        "first_clean_version" => Box::new(first_clean_version::call),
        _ => return None,
    })
}

fn error(code: EbbErrorCode, message: impl Into<String>) -> EbbError {
    EbbError::new(code, message)
}

/// The argument when it is a string.
fn text<'a>(args: &'a Map<String, Value>, key: &str) -> Option<&'a str> {
    args.get(key).and_then(Value::as_str)
}

/// The argument trimmed, empty when it is not a string.
fn trimmed<'a>(args: &'a Map<String, Value>, key: &str) -> &'a str {
    js_trim(text(args, key).unwrap_or_default())
}

/// `as_of`, else `asOf`, trimmed. A string that is not a day is refused.
fn as_of_arg(args: &Map<String, Value>) -> Result<Option<&str>, EbbError> {
    let Some(day) = text(args, "as_of").or_else(|| text(args, "asOf")) else {
        return Ok(None);
    };
    let day = js_trim(day);
    if !is_iso_date(&day.into()) {
        return Err(error(
            EbbErrorCode::InvalidDate,
            format!("'as_of' must be a valid date (YYYY-MM-DD), got \"{day}\"."),
        ));
    }
    Ok(Some(day))
}

/// A successful result whose text is `text`.
fn reply(text: String, structured: Value) -> Value {
    json!({
        "content": [{ "type": "text", "text": text }],
        "structuredContent": structured,
        "isError": false,
    })
}

/// A successful result whose text is the indented JSON of `payload`.
fn reply_json(payload: &Value, structured: Value) -> Value {
    reply(stringify(payload, 2), structured)
}
