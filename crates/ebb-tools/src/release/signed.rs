//! Ported from `tools/site-data/release.ts` and `releases.ts`: the signed release and release log.
//!
//! Left to the website: its records, and the verifier of the pinned 2026.11.11 release, which runs
//! the published `@velella/ebb@0.2.0` JavaScript.

use crate::recording::sha256;
use crate::{Error, Result};
use serde_json::Value;
use std::path::Path;
use velella_ebb::data_release_log::verify_release_log;
use velella_ebb::data_signature::verify_artifact_signature;
use velella_ebb::data_source::DataSourceOptions;
use velella_ebb::verify::verify;

pub struct SiteReleaseInput<'a> {
    pub bundle_path: &'a Path,
    pub signature_path: &'a Path,
    pub version: &'a str,
    pub sha256: &'a str,
}

/// The registries of one signed, complete data release.
pub fn read_site_registries(input: &SiteReleaseInput) -> Result<Vec<Value>> {
    let bytes = std::fs::read(input.bundle_path)?;
    let signature = std::fs::read_to_string(input.signature_path)?;
    let digest = sha256(&bytes);
    let well_formed = input.sha256.len() == 64
        && input
            .sha256
            .bytes()
            .all(|b| matches!(b, b'0'..=b'9' | b'a'..=b'f'));
    if !well_formed || input.sha256 != digest {
        return Err(Error(format!(
            "Site data release SHA-256 mismatch: expected {}, got {digest}.",
            input.sha256
        )));
    }
    let verified = verify(&bytes, Some(&signature), &DataSourceOptions::default())
        .map_err(|e| Error(e.message))?;
    let manifest = &verified.bundle["manifest"];
    let ecosystem = manifest["ecosystem"]
        .as_str()
        .is_some_and(|e| !e.is_empty());
    if manifest["version"] != input.version || ecosystem {
        return Err(Error(format!(
            "Expected complete Ebb data release {}, got {}.",
            input.version,
            manifest["version"].as_str().unwrap_or("undefined")
        )));
    }
    Ok(manifest["files"]
        .as_array()
        .into_iter()
        .flatten()
        .filter(|file| file["kind"] == "registry")
        .filter_map(|file| {
            let path = file["path"].as_str()?;
            verified.bundle["files"].get(path).cloned()
        })
        .collect())
}

/// Every rule of the release.
pub fn read_site_release(input: &SiteReleaseInput) -> Result<Vec<Value>> {
    Ok(read_site_registries(input)?
        .iter()
        .flat_map(|registry| registry["rules"].as_array().cloned().unwrap_or_default())
        .collect())
}

/// The signed release log next to the bundle, whose last entry must name that bundle.
pub fn read_site_release_log(
    bundle_path: &Path,
    version: &str,
    digest: &str,
) -> Result<Vec<Value>> {
    let directory = bundle_path.parent().unwrap_or(Path::new(""));
    let directory = if directory.as_os_str().is_empty() {
        Path::new(".")
    } else {
        directory
    };
    let log = std::fs::read(directory.join("release-log.jsonl"))?;
    let signature = std::fs::read_to_string(directory.join("release-log.jsonl.sigstore.json"))?;
    verify_artifact_signature(&log, &signature, None, None).map_err(|e| Error(e.0))?;
    let entries =
        verify_release_log(&String::from_utf8_lossy(&log)).map_err(|e| Error(e.message))?;
    let matches = entries.last().is_some_and(|latest| {
        latest["version"] == version && latest["bundleSha256"] == format!("sha256:{digest}")
    });
    if !matches {
        return Err(Error(format!(
            "Signed release log does not match site bundle {version}."
        )));
    }
    Ok(entries)
}
