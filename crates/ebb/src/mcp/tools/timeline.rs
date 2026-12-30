//! Ported from `src/mcp/tools/timeline.ts`.

use indexmap::IndexSet;
use serde_json::{Map, Value, json};

use super::{as_of_arg, error, reply_json, trimmed};
use crate::errors::{EbbError, EbbErrorCode};
use crate::purl::parse_purl;
use crate::timeline::{TimelineOptions, timeline};

pub(super) fn call(args: &Map<String, Value>) -> Result<Value, EbbError> {
    let purl = trimmed(args, "purl");
    let version = trimmed(args, "version");
    let day = as_of_arg(args);
    if purl.is_empty() {
        return Err(error(
            EbbErrorCode::InvalidPurl,
            "'purl' parameter is required and must not be empty.",
        ));
    }
    if version.is_empty() {
        return Err(error(
            EbbErrorCode::InvalidVersion,
            "'version' parameter is required and must not be empty.",
        ));
    }
    let options = TimelineOptions {
        as_of: day?,
        rules: None,
    };
    if purl.to_lowercase().starts_with("pkg:") {
        parse_purl(purl)?;
    }
    let document = timeline(purl, Some(version), &options)?;
    let result = json!({
        "schemaVersion": document["schemaVersion"],
        "query": document["query"],
        "milestones": document["milestones"],
        "operations": document["operations"],
    });
    let urls: IndexSet<&str> = document["milestones"]
        .as_array()
        .into_iter()
        .flatten()
        .filter_map(|milestone| milestone["source"]["url"].as_str())
        .collect();
    let mut structured = result.clone();
    structured["asOf"] = document["query"]["asOf"].clone();
    structured["sourceUrls"] = json!(urls);
    Ok(reply_json(&result, structured))
}
