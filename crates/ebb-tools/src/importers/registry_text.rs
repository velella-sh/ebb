//! Ported from `tools/importers/registry-text.ts`.

use super::iso_date;
use chrono::{DateTime, Utc};
use serde_json::{Value, json};

/// Why a registry is the only source of its own flag; `registry` is npm, NuGet or Packagist.
pub fn publisher(registry: &str) -> Value {
    let note = match registry {
        "npm" => Some("npm publishes the maintainer’s deprecation flag for these versions."),
        "NuGet" => Some("NuGet publishes the deprecation notice for these versions."),
        "Packagist" => Some("Packagist publishes the package abandonment flag."),
        _ => None,
    };
    let mut out = json!({ "reason": "sole-publisher" });
    if let Some(note) = note {
        out["note"] = json!(note);
    }
    out
}

/// The record that a vendor gives no date.
pub fn no_deadline(source: &str, now: DateTime<Utc>) -> Value {
    json!({ "reason": "vendor-gives-no-date", "source": source, "checkedAt": iso_date(now) })
}

/// The record that a vendor names no successor.
pub fn no_successor(source: &str) -> Value {
    json!({ "reason": "vendor-names-none", "source": source })
}

/// The title of a deprecation rule.
pub fn deprecated_title(name: &str, majors: Option<&str>) -> String {
    match majors.filter(|m| !m.is_empty()) {
        None => format!("{name} is deprecated"),
        Some(majors) if majors.contains('–') => format!("{name} majors {majors} are deprecated"),
        Some(major) => format!("{name} major {major} is deprecated"),
    }
}

/// The summary of a NuGet deprecation.
pub fn nuget_summary(name: &str, count: u64, reasons: &str, message: Option<&str>) -> String {
    let versions = if count == 1 { "version" } else { "versions" };
    let reason = if reasons.contains(", ") {
        "reasons"
    } else {
        "reason"
    };
    let claim = format!(
        "NuGet marks {count} listed stable {versions} of {name} as deprecated ({reason}: {reasons})."
    );
    match message.filter(|m| !m.is_empty()) {
        Some(message) => format!("{claim} The publisher's message: \"{message}\""),
        None => claim,
    }
}

/// The summary of an abandoned Packagist package.
pub fn packagist_summary(name: &str, replacement: Option<&str>, names_package: bool) -> String {
    let marked = format!("Packagist marks {name} as abandoned");
    match replacement {
        None => format!("{marked}."),
        Some(other) if names_package => {
            format!("{marked}, and the author suggests using {other} instead.")
        }
        Some(other) => format!("{marked}, and the author points to {other}."),
    }
}
