//! Ported from `src/sbom/spdx.ts`.

use serde_json::{Map, Value, json};

use super::document::{json_ld_records, spdx_package_identity};
use super::index::EnrichSbomOptions;
use super::model::{
    Evidence, SbomSummary, enrichment_release, evidence_comment, evidence_for, is_ebb_reference,
    is_support_deadline, previous_value, records, spdx_has_type,
};
use super::predictions::{PredictionWrite, prediction_for};
use super::spdx_annotations::{annotate_prediction_spdx2, annotate_spdx2, spdx3_annotations};
use crate::errors::EbbError;
use crate::registry::js_string;

const SPDX2_REFERENCE_TYPE: &str = "LocationRef-ebb-lifecycle";
const SUPPORT_LEVEL: &str = "endOfSupport";

struct Enriched {
    evidence: Vec<Evidence>,
    unmaintained: Vec<Value>,
    prediction: PredictionWrite,
}

fn enrich_package(
    pkg: &mut Value,
    summary: &mut SbomSummary,
    spdx3: bool,
    options: &EnrichSbomOptions<'_>,
) -> Result<Enriched, EbbError> {
    let ref_key = if spdx3 { "externalRef" } else { "externalRefs" };
    let refs: Vec<Value> = if spdx3 {
        json_ld_records(pkg.get(ref_key), ref_key)?
    } else {
        records(pkg.get(ref_key), ref_key)?
    }
    .into_iter()
    .cloned()
    .collect();
    let old: Vec<&Value> = refs
        .iter()
        .filter(|found| {
            if spdx3 {
                let locator = match found.get("locator") {
                    Some(Value::Array(items)) => items.first(),
                    locator => locator,
                };
                found["type"] == "ExternalRef" && is_ebb_reference(locator, found.get("comment"))
            } else {
                found["referenceCategory"] == "OTHER"
                    && found["referenceType"] == SPDX2_REFERENCE_TYPE
                    && is_ebb_reference(found.get("referenceLocator"), found.get("comment"))
            }
        })
        .collect();
    let release = {
        let identity = spdx_package_identity(pkg, spdx3)?;
        let cpes: Vec<Option<&Value>> = if identity.purl.is_some() {
            Vec::new()
        } else if spdx3 {
            json_ld_records(pkg.get("externalIdentifier"), "externalIdentifier")?
                .into_iter()
                .filter(|id| id["externalIdentifierType"] == "cpe23")
                .map(|id| id.get("identifier"))
                .collect()
        } else {
            refs.iter()
                .filter(|found| {
                    let kind = js_string(found.get("referenceType"));
                    found["referenceCategory"] == "SECURITY"
                        && [
                            "cpe23Type",
                            "cpe23",
                            "http://spdx.org/rdf/references/cpe23Type",
                        ]
                        .contains(&kind.as_str())
                })
                .map(|found| found.get("referenceLocator"))
                .collect()
        };
        enrichment_release(identity.purl, identity.version, &cpes)?
    };
    let (evidence, unmaintained) = evidence_for(pkg, release.as_ref(), summary, options.ebb)?;
    let prediction = prediction_for(release.as_ref(), options.ebb.is_some(), options.predictions)?;
    let enriched = Enriched {
        evidence,
        unmaintained,
        prediction,
    };
    let evidence = &enriched.evidence;
    if old.is_empty() && evidence.is_empty() {
        return Ok(enriched);
    }

    let date_key = if spdx3 {
        "validUntilTime"
    } else {
        "validUntilDate"
    };
    let owned_date = pkg[date_key].as_str().is_some_and(|date| {
        old.iter()
            .any(|found| previous_value(found, date_key).as_deref() == Some(date))
    });
    let owned_support = spdx3
        && pkg["supportLevel"] == json!([SUPPORT_LEVEL])
        && old
            .iter()
            .any(|found| previous_value(found, "supportLevel").as_deref() == Some(SUPPORT_LEVEL));
    let mut date = pkg.get(date_key).filter(|_| !owned_date).cloned();
    let mut support = pkg.get("supportLevel").filter(|_| !owned_support).cloned();

    let added: Vec<Value> = evidence
        .iter()
        .map(|entry| {
            let mut writes = Vec::new();
            if let Some(day) = &entry.date
                && is_support_deadline(entry)
                && date.is_none()
            {
                let timestamp = format!("{}T00:00:00Z", js_string(Some(day)));
                writes.push(format!("{date_key}={timestamp}"));
                date = Some(timestamp.into());
                if spdx3 && support.is_none() {
                    support = Some(json!([SUPPORT_LEVEL]));
                    writes.push(format!("supportLevel={SUPPORT_LEVEL}"));
                }
            }
            let comment = evidence_comment(entry, &writes);
            if spdx3 {
                let notice =
                    ["end-of-life", "scheduled-end-of-life"].contains(&entry.event.as_str());
                json!({
                    "type": "ExternalRef",
                    "externalRefType": if notice { "eolNotice" } else { "other" },
                    "locator": [entry.url],
                    "comment": comment,
                })
            } else {
                json!({
                    "referenceCategory": "OTHER",
                    "referenceType": SPDX2_REFERENCE_TYPE,
                    "referenceLocator": entry.url,
                    "comment": comment,
                })
            }
        })
        .collect();
    let kept: Vec<Value> = refs
        .iter()
        .filter(|found| !old.contains(found))
        .cloned()
        .chain(added)
        .collect();
    if let Some(fields) = pkg.as_object_mut() {
        if let Some(date) = date {
            fields.insert(date_key.to_owned(), date);
        } else if owned_date {
            fields.shift_remove(date_key);
        }
        if spdx3 && let Some(support) = support {
            fields.insert("supportLevel".to_owned(), support);
        } else if owned_support {
            fields.shift_remove("supportLevel");
        }
        fields.insert(ref_key.to_owned(), kept.into());
    }
    Ok(enriched)
}

pub fn enrich_spdx(
    document: &mut Value,
    summary: &mut SbomSummary,
    timestamp: &str,
    spdx3_version: Option<&str>,
    options: &EnrichSbomOptions<'_>,
) -> Result<(), EbbError> {
    let Some(version) = spdx3_version else {
        records(document.get("packages"), "packages")?;
        for pkg in document
            .get_mut("packages")
            .and_then(Value::as_array_mut)
            .into_iter()
            .flatten()
        {
            let found = enrich_package(pkg, summary, false, options)?;
            annotate_spdx2(pkg, &found.evidence, &found.unmaintained, timestamp)?;
            annotate_prediction_spdx2(pkg, &found.prediction, timestamp)?;
        }
        return Ok(());
    };
    let compact = document.get("@graph").is_none();
    let mut compact_node: Map<String, Value> = document.as_object().cloned().unwrap_or_default();
    compact_node.shift_remove("@context");
    let mut graph: Vec<Value> = if compact {
        vec![compact_node.into()]
    } else {
        records(document.get("@graph"), "@graph")?
            .into_iter()
            .cloned()
            .collect()
    };
    let mut annotations = spdx3_annotations(&graph, version, timestamp, options.predictions);
    for node in &mut graph {
        if spdx_has_type(node, "software_Package") {
            let found = enrich_package(node, summary, true, options)?;
            annotations.add(
                node,
                &found.evidence,
                &found.unmaintained,
                &found.prediction,
            );
        }
    }
    let enriched = annotations.finish(&graph);
    let Some(fields) = document.as_object_mut() else {
        return Ok(());
    };
    match enriched {
        Some(enriched) => {
            if compact {
                // A graph keeps the compact package and its new annotation as peers in the default graph.
                // TypeScript deletes the keys the node still has, so a removed field stays on the document.
                for key in graph
                    .first()
                    .and_then(Value::as_object)
                    .into_iter()
                    .flatten()
                {
                    fields.shift_remove(key.0);
                }
            }
            fields.insert("@graph".to_owned(), enriched.into());
        }
        None => {
            // An unchanged `@graph` keeps what `enrich_package` did to its nodes.
            if compact {
                if let Some(Value::Object(node)) = graph.pop() {
                    fields.extend(node);
                }
            } else {
                fields.insert("@graph".to_owned(), graph.into());
            }
        }
    }
    Ok(())
}
