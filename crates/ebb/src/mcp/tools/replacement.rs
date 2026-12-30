//! Ported from `src/mcp/tools/replacement.ts`.

use serde_json::{Map, Value, json};

use super::check::extract_purl_and_version;
use super::{error, reply_json, text, trimmed};
use crate::check_core::{CheckOptions, check};
use crate::errors::{EbbError, EbbErrorCode};
use crate::mcp::format::{format_check_result, with_lifecycle_fields};
use crate::replacement_core::replacement_details;

pub(super) fn call(args: &Map<String, Value>) -> Result<Value, EbbError> {
    if trimmed(args, "purl").is_empty() {
        return Err(error(
            EbbErrorCode::InvalidPurl,
            "'purl' parameter is required and must not be empty.",
        ));
    }
    let (purl, version) = extract_purl_and_version(
        text(args, "purl").unwrap_or_default(),
        text(args, "version"),
    );
    let Some(version) = version else {
        return Err(error(
            EbbErrorCode::InvalidVersion,
            format!(
                "A version is required to find a replacement for \"{purl}\". Provide it in the PURL (e.g. \"{purl}@<version>\") or pass the \"version\" argument."
            ),
        ));
    };
    let checked = check(&purl, Some(&version), &CheckOptions::default())?;
    let formatted = with_lifecycle_fields(&format_check_result(&checked));
    let mut payload = json!({ "purl": purl, "version": version });
    let details = replacement_details(&purl, &version)?;
    for (key, value) in details.as_object().into_iter().flatten() {
        payload[key.as_str()] = value.clone();
    }
    let mut structured = payload.clone();
    structured["matches"] = formatted["matches"].clone();
    structured["sourceUrls"] = formatted["sourceUrls"].clone();
    Ok(reply_json(&payload, structured))
}
