//! Ported from `src/sbom/detect.ts`.

use std::sync::LazyLock;

use regex::Regex;
use serde_json::Value;

use super::document::spdx_has_type;
use crate::registry::js_string;

/// The JSON SBOM families Ebb can read.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum SbomFamily {
    Cyclonedx,
    Spdx2,
    Spdx3,
}

impl SbomFamily {
    pub const fn as_str(self) -> &'static str {
        match self {
            Self::Cyclonedx => "cyclonedx",
            Self::Spdx2 => "spdx2",
            Self::Spdx3 => "spdx3",
        }
    }
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct DetectedSbom {
    pub family: SbomFamily,
    /// CycloneDX `specVersion`, `SPDX-2.3`, or the SPDX 3 context version.
    pub spec_version: String,
}

static CONTEXT: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"^https://spdx\.org/rdf/(3\.0\.[01])/spdx-context\.jsonld$").expect("a pattern")
});

/// `None` when the document is not CycloneDX 1.2–1.7, SPDX 2.3 or SPDX 3.0.
pub fn detect_sbom(document: &Value) -> Option<DetectedSbom> {
    let found = |family, spec_version: &str| {
        Some(DetectedSbom {
            family,
            spec_version: spec_version.to_owned(),
        })
    };
    let spec = js_string(document.get("specVersion"));
    if document["bomFormat"] == "CycloneDX"
        && ["1.2", "1.3", "1.4", "1.5", "1.6", "1.7"].contains(&spec.as_str())
    {
        return found(SbomFamily::Cyclonedx, &spec);
    }
    if document["spdxVersion"] == "SPDX-2.3" {
        return found(SbomFamily::Spdx2, "SPDX-2.3");
    }
    let graph = document.get("@graph");
    if graph.is_some_and(Value::is_array)
        || graph.is_none() && spdx_has_type(document, "software_Package")
    {
        let context = document.get("@context");
        let contexts = match context {
            Some(Value::Array(items)) => items.iter().collect(),
            other => other.into_iter().collect::<Vec<_>>(),
        };
        let version = contexts.iter().find_map(|value| {
            let found = CONTEXT.captures(value.as_str()?)?;
            found.get(1).map(|version| version.as_str())
        });
        if let Some(version) = version {
            return found(SbomFamily::Spdx3, version);
        }
    }
    None
}
