//! Ported from `src/mcp/resources/cutoff.ts`.

use serde_json::json;

use super::cutoff_data::cutoff_data;
use crate::mcp::types::ResourceHandler;

pub(super) fn handler(uri: &str) -> Option<ResourceHandler> {
    let text = cutoff_data().get(uri.strip_prefix("ebb://cutoff/")?)?;
    let uri = uri.to_owned();
    Some(Box::new(move |_| {
        Ok(json!({
            "contents": [{ "uri": uri, "mimeType": "application/json", "text": text }],
        }))
    }))
}
