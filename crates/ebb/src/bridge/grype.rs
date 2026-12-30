//! Ported from `src/bridge/grype.ts`.

use indexmap::IndexSet;
use serde_json::Value;

use super::types::{BridgePackageItem, ScannerBridgeInput};
use crate::errors::{EbbError, EbbErrorCode};
use crate::purl::js_trim;
use crate::registry::js_string;
use crate::sbom::model::truthy;
use crate::validate::js;

const WARNING: &str = "Grype reports list only vulnerable artifacts by default. For a complete package inventory lifecycle evaluation, supply a Syft SBOM document.";

/// The object of a report given parsed or as text (a `Value::String`).
pub(crate) fn report(content: &Value, unparsed: &str, invalid: &str) -> Result<Value, EbbError> {
    let unavailable = |message: String| EbbError::new(EbbErrorCode::DataUnavailable, message);
    let raw = match content.as_str() {
        Some(text) => js::parse(text)
            .map_err(|error| unavailable(format!("{unparsed}: {}", error.message)))?,
        None => content.clone(),
    };
    if !raw.is_object() && !raw.is_array() {
        return Err(unavailable(invalid.to_owned()));
    }
    Ok(raw)
}

/// `String(value || other || fallback)`
pub(crate) fn first(values: &[Option<&Value>], fallback: &str) -> String {
    values
        .iter()
        .flatten()
        .find(|value| truthy(value))
        .map_or_else(|| fallback.to_owned(), |value| js_string(Some(value)))
}

fn source_target(raw: &Value) -> String {
    match &raw["source"]["target"] {
        Value::String(target) => target.clone(),
        target if target.is_object() || target.is_array() => js::stringify(target, 0),
        _ => "target".to_owned(),
    }
}

fn distro(raw: &Value, target: &str) -> Option<BridgePackageItem> {
    let name = js_trim(raw["distro"]["name"].as_str().unwrap_or_default());
    let version = js_trim(raw["distro"]["version"].as_str().unwrap_or_default());
    if name.is_empty() || version.is_empty() {
        return None;
    }
    let key = name.to_lowercase();
    Some(BridgePackageItem {
        id: format!("os:{key}"),
        name: name.to_owned(),
        version: version.to_owned(),
        purl: Some(format!("pkg:generic/{key}@{version}")),
        target: target.to_owned(),
    })
}

fn artifact(artifact: &Value, target: &str) -> BridgePackageItem {
    BridgePackageItem {
        id: first(&[artifact.get("id"), artifact.get("name")], "unknown"),
        name: first(&[artifact.get("name")], ""),
        version: first(&[artifact.get("version")], ""),
        purl: artifact["purl"]
            .as_str()
            .filter(|purl| !purl.is_empty())
            .map(str::to_owned),
        target: target.to_owned(),
    }
}

fn scanner_version(raw: &Value, fallback: &str) -> String {
    raw["descriptor"]["version"]
        .as_str()
        .unwrap_or(fallback)
        .to_owned()
}

/// Reads a Syft JSON document and returns normalized package items.
pub fn read_syft_report(content: &Value) -> Result<ScannerBridgeInput, EbbError> {
    let raw = report(
        content,
        "Failed to parse Syft JSON document",
        "Syft document must be a valid JSON object",
    )?;
    let target = source_target(&raw);
    let mut items: Vec<BridgePackageItem> = distro(&raw, &target).into_iter().collect();
    items.extend(
        raw["artifacts"]
            .as_array()
            .into_iter()
            .flatten()
            .filter(|found| found.is_object() || found.is_array())
            .map(|found| artifact(found, &target)),
    );
    Ok(ScannerBridgeInput {
        scanner: "grype",
        scanner_version: scanner_version(&raw, "1.19.0"),
        target,
        items,
        warnings: Vec::new(),
        raw_report: raw,
    })
}

/// Reads a Grype JSON report, or a Syft document with `artifacts[]`.
pub fn read_grype_report(content: &Value) -> Result<ScannerBridgeInput, EbbError> {
    let raw = report(
        content,
        "Failed to parse Grype report JSON",
        "Grype report must be a valid JSON object",
    )?;
    if raw["artifacts"].is_array() && !raw.get("matches").is_some_and(truthy) {
        return read_syft_report(&raw);
    }
    let target = source_target(&raw);
    let mut items: Vec<BridgePackageItem> = distro(&raw, &target).into_iter().collect();
    let mut seen: IndexSet<String> = items.iter().map(|item| item.id.clone()).collect();
    for found in raw["matches"].as_array().into_iter().flatten() {
        let found = &found["artifact"];
        if !found.is_object() && !found.is_array() {
            continue;
        }
        let item = artifact(found, &target);
        let key = format!("{}::{}", item.id, item.purl.as_ref().unwrap_or(&item.name));
        if seen.insert(key) {
            items.push(item);
        }
    }
    Ok(ScannerBridgeInput {
        scanner: "grype",
        scanner_version: scanner_version(&raw, "0.87.0"),
        target,
        items,
        warnings: vec![WARNING.to_owned()],
        raw_report: raw,
    })
}
