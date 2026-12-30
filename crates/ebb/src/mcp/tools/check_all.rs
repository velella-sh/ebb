//! Ported from `src/mcp/tools/check_all.ts`.

use serde_json::{Map, Value};

use super::check::extract_purl_and_version;
use super::{as_of_arg, error, reply_json};
use crate::as_of::as_of;
use crate::check_all_core::check_all;
use crate::check_core::CheckOptions;
use crate::errors::{EbbError, EbbErrorCode};
use crate::mcp::format::{format_check_all_result, with_lifecycle_fields};
use crate::types::result::CheckAllItem;

fn item(purl: &str, version: Option<&str>) -> CheckAllItem {
    let (purl, version) = extract_purl_and_version(purl, version);
    CheckAllItem {
        purl,
        version: version.unwrap_or_default(),
    }
}

/// PURL strings and `{ purl, version }` objects; anything else is dropped.
pub fn normalize_batch_items(list: &[Value]) -> Vec<CheckAllItem> {
    list.iter()
        .filter_map(|raw| match raw {
            Value::String(purl) => Some(item(purl, None)),
            // An array is an object without a purl.
            Value::Object(_) | Value::Array(_) => Some(item(
                raw.get("purl").and_then(Value::as_str).unwrap_or_default(),
                raw.get("version").and_then(Value::as_str),
            )),
            _ => None,
        })
        .collect()
}

pub(super) fn check_items(items: &[CheckAllItem], day: Option<&str>) -> Result<Value, EbbError> {
    Ok(match day {
        Some(day) => as_of(day, None)?.check_all(items),
        None => check_all(items, &CheckOptions::default()),
    })
}

/// `{ ...payload, sourceUrls, results with lifecycle fields }`.
pub(super) fn structured(payload: &Value) -> Value {
    let mut out = payload.clone();
    out["sourceUrls"] = payload["provenance"]["sources"].clone();
    for entry in out["results"].as_array_mut().into_iter().flatten() {
        if entry.get("provenance").is_some() {
            *entry = with_lifecycle_fields(entry);
        }
    }
    out
}

pub(super) fn call(args: &Map<String, Value>) -> Result<Value, EbbError> {
    let list = |key| args.get(key).and_then(Value::as_array);
    let Some(list) = list("items").or_else(|| list("purls")) else {
        return Err(error(
            EbbErrorCode::InvalidPurl,
            "'items' or 'purls' parameter is required and must be an array of package URLs or items.",
        ));
    };
    let day = as_of_arg(args)?;
    let result = format_check_all_result(&check_items(&normalize_batch_items(list), day)?);
    Ok(reply_json(&result, structured(&result)))
}
