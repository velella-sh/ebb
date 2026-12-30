//! Ported from `src/bridge/trivy.ts`.

use serde_json::Value;

use super::grype::{first, report};
use super::types::{BridgePackageItem, ScannerBridgeInput};
use crate::errors::EbbError;
use crate::purl::js_trim;

const WARNING: &str = "Trivy report was generated without --list-all-pkgs; only packages with detected vulnerabilities were reported (or package inventory was omitted).";

fn package(pkg: &Value, target: &str) -> BridgePackageItem {
    let name = first(&[pkg.get("Name")], "");
    let version = first(&[pkg.get("Version")], "");
    let fallback = if !name.is_empty() && !version.is_empty() {
        format!("{name}@{version}")
    } else if name.is_empty() {
        "unknown".to_owned()
    } else {
        name.clone()
    };
    let purl = [&pkg["Identifier"]["PURL"], &pkg["PURL"]]
        .into_iter()
        .filter_map(Value::as_str)
        .find(|purl| !purl.is_empty())
        .map(str::to_owned);
    BridgePackageItem {
        id: first(&[pkg.get("ID")], &fallback),
        name,
        version,
        purl,
        target: target.to_owned(),
    }
}

/// Reads a Trivy JSON report.
pub fn read_trivy_report(content: &Value) -> Result<ScannerBridgeInput, EbbError> {
    let raw = report(
        content,
        "Failed to parse Trivy report JSON",
        "Trivy report must be a valid JSON object",
    )?;
    let target = first(&[raw.get("ArtifactName")], "target");
    let mut items = Vec::new();
    let os = &raw["Metadata"]["OS"];
    let family = js_trim(os["Family"].as_str().unwrap_or_default());
    let name = js_trim(os["Name"].as_str().unwrap_or_default());
    if !family.is_empty() && !name.is_empty() {
        let key = family.to_lowercase();
        items.push(BridgePackageItem {
            id: format!("os:{key}"),
            name: family.to_owned(),
            version: name.to_owned(),
            purl: Some(format!("pkg:generic/{key}@{name}")),
            target: target.clone(),
        });
    }
    let mut packages = false;
    for result in raw["Results"].as_array().into_iter().flatten() {
        let Some(list) = result["Packages"].as_array() else {
            continue;
        };
        packages = true;
        let place = first(&[result.get("Target")], &target);
        items.extend(
            list.iter()
                .filter(|pkg| pkg.is_object() || pkg.is_array())
                .map(|pkg| package(pkg, &place)),
        );
    }
    let warnings = if packages {
        Vec::new()
    } else {
        vec![WARNING.to_owned()]
    };
    let scanner_version = raw["ScannerVersion"]
        .as_str()
        .unwrap_or("0.60.0")
        .to_owned();
    Ok(ScannerBridgeInput {
        scanner: "trivy",
        scanner_version,
        target,
        items,
        warnings,
        raw_report: raw,
    })
}
