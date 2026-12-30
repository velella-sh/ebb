//! Ported from `src/cli/format/maintenance.ts`.

use serde_json::Value;

use super::{list, show};

/// One line per observation, worded as in ELF-COMPONENT-08. It never names a lifecycle event.
pub fn maintenance_lines(evidence: &Value) -> Vec<String> {
    list(evidence)
        .iter()
        .map(|item| {
            let described = if item["kind"] == "publication-inactive" {
                format!("no publication since {}", show(&item["lastPublishedAt"]))
            } else if item["kind"] == "repository-archived" {
                "repository is archived".to_owned()
            } else {
                "registry marks the package abandoned".to_owned()
            };
            format!(
                "Maintenance signal: {described} ({} confidence, observed {}) {}",
                show(&item["confidence"]),
                show(&item["observedAt"]),
                show(&item["source"]["url"])
            )
        })
        .collect()
}
