//! Ported from `src/mcp/tools/predict.ts`.

use serde_json::{Map, Value, json};

use super::{error, text, trimmed};
use crate::errors::{EbbError, EbbErrorCode};
use crate::mcp::package_meta::read_installed_package_meta;
use crate::predict::predict_eol;
use crate::validate::js::stringify;

pub(super) fn call(args: &Map<String, Value>) -> Result<Value, EbbError> {
    let purl = text(args, "purl").unwrap_or_default();
    if trimmed(args, "purl").is_empty() {
        return Err(error(
            EbbErrorCode::InvalidPurl,
            "A PURL is required for prediction.",
        ));
    }
    let version = trimmed(args, "version");
    if version.is_empty() {
        return Err(error(
            EbbErrorCode::InvalidVersion,
            format!("A version is required to predict the deadline for \"{purl}\"."),
        ));
    }
    let prediction = predict_eol(purl, version)?.unwrap_or_default();
    let data_version = match &prediction["dataVersion"] {
        Value::Null => read_installed_package_meta().version.into(),
        version => version.clone(),
    };
    let result = json!({ "prediction": prediction });
    let mut structured = json!({
        "prediction": prediction,
        "purl": purl,
        "version": version,
        "dataVersion": data_version,
    });
    if let Some(evidence) = prediction["evidence"].as_array() {
        structured["sourceUrls"] = evidence
            .iter()
            .map(|source| source["url"].clone())
            .collect();
    }
    // This tool writes its keys in another order.
    Ok(json!({
        "isError": false,
        "structuredContent": structured,
        "content": [{ "type": "text", "text": stringify(&result, 2) }],
    }))
}
