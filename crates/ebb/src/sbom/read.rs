//! Ported from `src/sbom/read.ts`.

use indexmap::IndexMap;
use serde_json::{Map, Value};

use super::detect::{SbomFamily, detect_sbom};
use super::document::{
    PREDICTION_PROFILE, prediction_from_property, prediction_from_statement, records,
    spdx_has_type, spdx_package_identity,
};
use super::index::SbomFormat;
use crate::errors::{EbbError, EbbErrorCode};
use crate::purl::js_trim;
use crate::validate::issues::pointer_segment;
use crate::validate::js;

/// One software component found in an SBOM, with the exact JSON locations of its identity.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct SbomComponent {
    pub name: Option<String>,
    /// Declared Package URL, exactly as written in the document.
    pub purl: Option<String>,
    /// Declared version, exactly as written in the document.
    pub version: Option<String>,
    /// CycloneDX `bom-ref`, SPDX 2.3 `SPDXID` or SPDX 3 `spdxId`.
    pub id: Option<String>,
    /// RFC 6901 JSON Pointer to the component object.
    pub pointer: String,
    pub purl_pointer: Option<String>,
    pub version_pointer: Option<String>,
    /// Ebb lifecycle predictions already stored in the document for this component.
    pub predictions: Vec<Value>,
}

impl SbomComponent {
    /// The object TypeScript serializes, in its key order.
    pub fn to_value(&self) -> Value {
        let mut out = Map::new();
        out.insert("pointer".to_owned(), self.pointer.clone().into());
        out.insert("predictions".to_owned(), self.predictions.clone().into());
        for (key, value) in [
            ("name", &self.name),
            ("id", &self.id),
            ("purl", &self.purl),
            ("version", &self.version),
            ("purlPointer", &self.purl_pointer),
            ("versionPointer", &self.version_pointer),
        ] {
            if let Some(value) = value {
                out.insert(key.to_owned(), value.clone().into());
            }
        }
        out.into()
    }
}

#[derive(Clone, Debug, PartialEq)]
pub struct SbomReadResult {
    pub format: SbomFamily,
    pub spec_version: String,
    /// Components in document order. Components without a Package URL are included.
    pub components: Vec<SbomComponent>,
}

impl SbomReadResult {
    pub fn to_value(&self) -> Value {
        let components: Vec<Value> = self
            .components
            .iter()
            .map(SbomComponent::to_value)
            .collect();
        serde_json::json!({
            "format": self.format.as_str(),
            "specVersion": self.spec_version,
            "components": components,
        })
    }
}

fn pointer<S: AsRef<str>>(path: &[S]) -> String {
    path.iter()
        .map(|segment| format!("/{}", pointer_segment(segment.as_ref())))
        .collect()
}

fn text(value: Option<&Value>) -> Option<String> {
    value.and_then(Value::as_str).map(str::to_owned)
}

fn under(base: &[String], extra: &[String]) -> String {
    pointer(&[base, extra].concat())
}

fn child(path: &[String], parts: &[&str], index: usize) -> Vec<String> {
    let mut out = path.to_vec();
    out.extend(parts.iter().map(|part| (*part).to_owned()));
    out.push(index.to_string());
    out
}

fn cyclonedx_components(document: &Value) -> Result<Vec<SbomComponent>, EbbError> {
    let mut queue: Vec<(&Value, Vec<String>)> = Vec::new();
    let root = &document["metadata"]["component"];
    if root.is_object() {
        queue.push((root, vec!["metadata".to_owned(), "component".to_owned()]));
    }
    for (index, node) in records(document.get("components"), "components")?
        .into_iter()
        .enumerate()
    {
        queue.push((node, child(&[], &["components"], index)));
    }

    let mut found = Vec::new();
    let mut at = 0;
    while at < queue.len() {
        let (node, path) = queue[at].clone();
        at += 1;
        let predictions = records(node.get("properties"), "properties")?
            .into_iter()
            .filter(|property| property["name"] == PREDICTION_PROFILE)
            .filter_map(|property| prediction_from_property(property.get("value")))
            .collect();
        let purl = text(node.get("purl"));
        let version = text(node.get("version"));
        found.push(SbomComponent {
            name: text(node.get("name")),
            id: text(node.get("bom-ref")),
            pointer: pointer(&path),
            purl_pointer: purl.as_ref().map(|_| under(&path, &["purl".to_owned()])),
            version_pointer: version
                .as_ref()
                .map(|_| under(&path, &["version".to_owned()])),
            purl,
            version,
            predictions,
        });
        for (index, next) in records(node.get("components"), "components")?
            .into_iter()
            .enumerate()
        {
            queue.push((next, child(&path, &["components"], index)));
        }
        if node["pedigree"].is_object() {
            for key in ["ancestors", "descendants", "variants"] {
                let name = format!("pedigree.{key}");
                for (index, next) in records(node["pedigree"].get(key), &name)?
                    .into_iter()
                    .enumerate()
                {
                    queue.push((next, child(&path, &["pedigree", key], index)));
                }
            }
        }
    }
    Ok(found)
}

fn spdx_component(
    node: &Value,
    path: &[String],
    spdx3: bool,
    predictions: Vec<Value>,
) -> Result<SbomComponent, EbbError> {
    let identity = spdx_package_identity(node, spdx3)?;
    let purl = text(identity.purl);
    let version = text(identity.version);
    Ok(SbomComponent {
        name: text(node.get("name")),
        id: text(node.get(if spdx3 { "spdxId" } else { "SPDXID" })),
        pointer: pointer(path),
        purl_pointer: purl.as_ref().map(|_| under(path, &identity.purl_path)),
        version_pointer: version
            .as_ref()
            .map(|_| under(path, &[identity.version_path.to_owned()])),
        purl,
        version,
        predictions,
    })
}

fn spdx3_components(document: &Value) -> Result<Vec<SbomComponent>, EbbError> {
    let compact = document.get("@graph").is_none();
    let graph = if compact {
        vec![document]
    } else {
        records(document.get("@graph"), "@graph")?
    };
    let mut stored: IndexMap<&str, Vec<Value>> = IndexMap::new();
    for node in &graph {
        if node["type"] != "Annotation" {
            continue;
        }
        if let Some(subject) = node["subject"].as_str()
            && let Some(prediction) = prediction_from_statement(node.get("statement"))
        {
            stored.entry(subject).or_default().push(prediction);
        }
    }
    let mut found = Vec::new();
    for (index, node) in graph.iter().enumerate() {
        if !spdx_has_type(node, "software_Package") {
            continue;
        }
        let predictions = node["spdxId"]
            .as_str()
            .filter(|id| !id.is_empty())
            .and_then(|id| stored.get(id))
            .cloned()
            .unwrap_or_default();
        let path = if compact {
            Vec::new()
        } else {
            child(&[], &["@graph"], index)
        };
        found.push(spdx_component(node, &path, true, predictions)?);
    }
    Ok(found)
}

fn spdx2_components(document: &Value) -> Result<Vec<SbomComponent>, EbbError> {
    records(document.get("packages"), "packages")?
        .into_iter()
        .enumerate()
        .map(|(index, node)| {
            let predictions = records(node.get("annotations"), "annotations")?
                .into_iter()
                .filter_map(|annotation| prediction_from_statement(annotation.get("comment")))
                .collect();
            spdx_component(node, &child(&[], &["packages"], index), false, predictions)
        })
        .collect()
}

fn unavailable(message: &str) -> EbbError {
    EbbError::new(EbbErrorCode::DataUnavailable, message)
}

/// The document of a parsed value or of JSON text. A `Value::String` is text, as a string is in TypeScript.
fn parse_document(input: &Value) -> Result<Value, EbbError> {
    let value = match input.as_str() {
        Some(source) => {
            let trimmed = source.trim_start_matches(crate::purl::js_space);
            if trimmed.starts_with('<') {
                return Err(unavailable(
                    "SBOM XML is not supported. Convert it to JSON first.",
                ));
            }
            if trimmed.starts_with("SPDXVersion:") {
                return Err(unavailable(
                    "SPDX tag-value is not supported. Convert it to JSON first.",
                ));
            }
            let trimmed = js_trim(trimmed);
            js::parse(trimmed).map_err(|_| unavailable("Expected a JSON SBOM document."))?
        }
        None => input.clone(),
    };
    if !value.is_object() {
        return Err(unavailable("Expected a JSON SBOM object."));
    }
    Ok(value)
}

/// Read the components of a CycloneDX 1.2–1.7 JSON, SPDX 2.3 JSON or SPDX 3.0 JSON-LD SBOM.
pub fn read_sbom(input: &Value, format: Option<SbomFormat>) -> Result<SbomReadResult, EbbError> {
    let document = parse_document(input)?;
    let detected = detect_sbom(&document).filter(|found| {
        format.is_none_or(|wanted| {
            (wanted == SbomFormat::Cyclonedx) == (found.family == SbomFamily::Cyclonedx)
        })
    });
    let Some(detected) = detected else {
        return Err(unavailable(
            "Expected CycloneDX 1.2–1.7 JSON, SPDX 2.3 JSON, or SPDX 3.0 JSON-LD matching the requested format.",
        ));
    };
    let components = match detected.family {
        SbomFamily::Cyclonedx => cyclonedx_components(&document)?,
        SbomFamily::Spdx2 => spdx2_components(&document)?,
        SbomFamily::Spdx3 => spdx3_components(&document)?,
    };
    Ok(SbomReadResult {
        format: detected.family,
        spec_version: detected.spec_version,
        components,
    })
}
