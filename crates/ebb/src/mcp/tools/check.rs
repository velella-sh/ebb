//! Ported from `src/mcp/tools/check.ts`.

use serde_json::{Map, Value};

use super::{as_of_arg, error, reply_json, text, trimmed};
use crate::as_of::as_of;
use crate::check_core::{CheckOptions, check, check_range};
use crate::data::load::purl_to_ecosystems;
use crate::data_source::load_data_file;
use crate::errors::{EbbError, EbbErrorCode};
use crate::mcp::format::{format_check_result, with_lifecycle_fields};
use crate::purl::js_trim;

/// The versionless PURL and the version, from the argument or the PURL.
pub fn extract_purl_and_version(input: &str, explicit: Option<&str>) -> (String, Option<String>) {
    let purl = js_trim(input);
    let split = purl
        .rsplit_once('@')
        .filter(|_| purl.to_lowercase().starts_with("pkg:"));
    let clean = split.map_or(purl, |(clean, _)| clean).to_owned();
    let explicit = explicit.map(js_trim).filter(|version| !version.is_empty());
    let embedded = split.map(|(_, version)| version).filter(|v| !v.is_empty());
    (clean, explicit.or(embedded).map(str::to_owned))
}

fn ecosystem_rule_count(purl: &str) -> (String, usize) {
    if let Some(primary) = purl_to_ecosystems(purl).into_iter().next()
        && primary != "unknown"
        && let Ok(data) = load_data_file(&format!("registry/{primary}.json"))
    {
        let count = data["rules"].as_array().map_or(0, Vec::len);
        return (primary, count);
    }
    ("unknown".to_owned(), 0)
}

pub(super) fn call(args: &Map<String, Value>) -> Result<Value, EbbError> {
    if trimmed(args, "purl").is_empty() {
        return Err(error(
            EbbErrorCode::InvalidPurl,
            "'purl' parameter is required and must not be empty.",
        ));
    }
    let day = as_of_arg(args)?;
    let (purl, version) = extract_purl_and_version(
        text(args, "purl").unwrap_or_default(),
        text(args, "version"),
    );
    let Some(version) = version else {
        return Err(error(
            EbbErrorCode::InvalidVersion,
            format!(
                "A version is required to check \"{purl}\". Provide it in the PURL (e.g. \"{purl}@<version>\") or pass the \"version\" argument."
            ),
        ));
    };

    if version.starts_with("vers:") {
        let range = format_check_result(&check_range(&purl, &version, &CheckOptions::on(day))?);
        return Ok(reply_json(&range, with_lifecycle_fields(&range)));
    }

    let raw = match day {
        Some(day) => as_of(day, None)?.check(&purl, &version)?,
        None => check(&purl, Some(&version), &CheckOptions::default())?,
    };
    let mut result = format_check_result(&raw);
    if raw["status"] == "no-data" {
        let (ecosystem, count) = ecosystem_rule_count(&purl);
        let known = format!("Ebb knows {count} rules for the {ecosystem} ecosystem.");
        result["message"] = match raw["reason"].as_str() {
            Some("before-oldest-line") => format!(
                "Version {version} is older than the oldest finished release line Ebb knows for this component ({purl}). This is not proof of support. {known}"
            ),
            Some("support-not-stated") => format!(
                "The vendor does not say whether version {version} of {purl} is supported ({}). This is not proof of support.",
                raw["supportStatement"]["url"].as_str().unwrap_or("undefined")
            ),
            _ => format!(
                "Ebb has no rule for this component ({purl}). This is not proof of support. {known}"
            ),
        }
        .into();
        result["ecosystem"] = ecosystem.into();
        result["ecosystemRules"] = count.into();
    }
    Ok(reply_json(&result, with_lifecycle_fields(&result)))
}
