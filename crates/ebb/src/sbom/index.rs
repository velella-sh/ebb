//! Ported from `src/sbom/index.ts`.

use chrono::{DateTime, Utc};
use serde_json::Value;

use super::cyclonedx::enrich_cyclone_dx;
use super::detect::{SbomFamily, detect_sbom};
use super::model::SbomSummary;
use super::spdx::enrich_spdx;
use crate::create::EbbInstance;
use crate::errors::{EbbError, EbbErrorCode};

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum SbomFormat {
    Cyclonedx,
    Spdx,
}

#[derive(Default)]
pub struct EnrichSbomOptions<'a> {
    /// A caller-owned, offline Ebb instance.
    pub ebb: Option<&'a EbbInstance>,
    /// Also write each component's lifecycle prediction.
    pub predictions: bool,
}

#[derive(Debug)]
pub struct EnrichedSbom {
    pub document: Value,
    pub summary: SbomSummary,
}

pub fn enrich_sbom(
    input: &Value,
    format: Option<SbomFormat>,
    now: DateTime<Utc>,
    options: &EnrichSbomOptions<'_>,
) -> Result<EnrichedSbom, EbbError> {
    let unavailable = |message| EbbError::new(EbbErrorCode::DataUnavailable, message);
    if !input.is_object() {
        return Err(unavailable("Expected a JSON SBOM object."));
    }
    let mut document = input.clone();
    let mut summary = SbomSummary::default();
    let detected = detect_sbom(&document);

    match detected {
        // CycloneDX 1.2 is read only: its components cannot carry `properties`.
        Some(found)
            if found.family == SbomFamily::Cyclonedx
                && found.spec_version != "1.2"
                && format != Some(SbomFormat::Spdx) =>
        {
            enrich_cyclone_dx(&mut document, &mut summary, options)?;
        }
        Some(found)
            if found.family != SbomFamily::Cyclonedx && format != Some(SbomFormat::Cyclonedx) =>
        {
            let timestamp = now.format("%Y-%m-%dT%H:%M:%SZ").to_string();
            let version = (found.family == SbomFamily::Spdx3).then_some(&*found.spec_version);
            enrich_spdx(&mut document, &mut summary, &timestamp, version, options)?;
        }
        _ => {
            return Err(unavailable(
                "Expected CycloneDX 1.3–1.7 JSON, SPDX 2.3 JSON, or SPDX 3.0 JSON-LD matching --format.",
            ));
        }
    }
    Ok(EnrichedSbom { document, summary })
}
