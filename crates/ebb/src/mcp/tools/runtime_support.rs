//! Ported from `src/mcp/tools/runtime_support.ts`.

use serde_json::{Map, Value, json};

use super::{error, reply_json, text};
use crate::compat::{first_supporting, supports};
use crate::errors::{EbbError, EbbErrorCode};
use crate::mcp::package_meta::read_installed_package_meta;

pub(super) fn call(args: &Map<String, Value>) -> Result<Value, EbbError> {
    let given = |key| text(args, key).filter(|value| !value.is_empty());
    let version = given("version");
    let (Some(purl), Some(runtime), Some(runtime_version), false) = (
        given("purl"),
        given("runtimePurl"),
        given("runtimeVersion"),
        version.is_none() && args.contains_key("version"),
    ) else {
        return Err(error(
            EbbErrorCode::InvalidPurl,
            "purl, runtimePurl, and runtimeVersion must be non-empty strings, as must version when supplied.",
        ));
    };
    let result = match version {
        Some(version) => supports(purl, version, runtime, runtime_version, None)?,
        None => first_supporting(purl, runtime, runtime_version, None)?,
    };
    let mut structured = result.clone();
    structured["purl"] = purl.into();
    if let Some(version) = version {
        structured["version"] = version.into();
    }
    structured["dataVersion"] = read_installed_package_meta().version.into();
    if result["status"] != "unknown" {
        structured["sourceUrls"] = json!([result["row"]["source"]["url"]]);
    }
    Ok(reply_json(&result, structured))
}
