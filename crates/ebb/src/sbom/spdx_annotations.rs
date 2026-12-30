//! Ported from `src/sbom/spdx-annotations.ts`.

use indexmap::IndexSet;
use serde_json::{Map, Value, json};

use super::model::{Evidence, PROFILE_PREFIX, UNMAINTAINED_PROFILE, records, spdx_has_type};
use super::predictions::{PredictionWrite, is_prediction_statement, prediction_statement};
use crate::errors::EbbError;
use crate::registry::js_string;
use crate::validate::js;

const AUTHOR: &str = "urn:ebb:lifecycle:annotator";
const ANNOTATION_PREFIX: &str = "urn:ebb:lifecycle:annotation:";
const PREDICTION_PREFIX: &str = "urn:ebb:lifecycle:prediction:";
const UNMAINTAINED_PREFIX: &str = "urn:ebb:lifecycle:unmaintained:";
const SPDX2_ANNOTATOR: &str = "Organization: Ebb";

fn statement(evidence: &Evidence) -> String {
    let mut out = Map::new();
    out.insert("profile".to_owned(), PROFILE_PREFIX.into());
    out.insert("ruleId".to_owned(), evidence.rule_id.clone().into());
    out.insert("event".to_owned(), evidence.event.clone().into());
    out.insert("ruleUrl".to_owned(), evidence.url.clone().into());
    out.insert(
        "evidenceUrls".to_owned(),
        evidence.evidence_urls.clone().into(),
    );
    if let Some(date) = &evidence.date {
        out.insert("date".to_owned(), date.clone());
    }
    if let Some(replacement) = &evidence.replacement {
        out.insert("replacement".to_owned(), replacement.clone());
    }
    js::stringify(&out.into(), 0)
}

fn has_profile(value: Option<&Value>, profile: &str) -> bool {
    let start = format!("{{\"profile\":\"{profile}\",");
    value
        .and_then(Value::as_str)
        .is_some_and(|text| text.starts_with(&start))
}

fn is_statement(value: Option<&Value>) -> bool {
    has_profile(value, PROFILE_PREFIX)
}

fn maintenance_statement(evidence: &Value) -> String {
    js::stringify(
        &json!({ "profile": UNMAINTAINED_PROFILE, "evidence": evidence }),
        0,
    )
}

fn is_maintenance_statement(value: Option<&Value>) -> bool {
    has_profile(value, UNMAINTAINED_PROFILE)
}

/// The annotations Ebb wrote with a comment `owned` accepts, and the rest.
fn split(
    annotations: &[&Value],
    owned: impl Fn(Option<&Value>) -> bool,
) -> (Vec<Value>, Vec<Value>) {
    let mine = |entry: &Value| {
        entry["annotator"] == SPDX2_ANNOTATOR
            && entry["annotationType"] == "OTHER"
            && owned(entry.get("comment"))
    };
    let (old, rest): (Vec<&&Value>, Vec<&&Value>) =
        annotations.iter().partition(|entry| mine(entry));
    (
        old.into_iter().map(|entry| (*entry).clone()).collect(),
        rest.into_iter().map(|entry| (*entry).clone()).collect(),
    )
}

fn annotation(old: &[Value], comment: String, timestamp: &str) -> Value {
    let previous = old
        .iter()
        .find(|found| found["comment"] == comment.as_str())
        .and_then(|found| found["annotationDate"].as_str());
    json!({
        "annotationType": "OTHER",
        "annotator": SPDX2_ANNOTATOR,
        "annotationDate": previous.unwrap_or(timestamp),
        "comment": comment,
    })
}

pub fn annotate_spdx2(
    pkg: &mut Value,
    evidence: &[Evidence],
    unmaintained: &[Value],
    timestamp: &str,
) -> Result<(), EbbError> {
    if pkg.get("annotations").is_none() && evidence.is_empty() && unmaintained.is_empty() {
        return Ok(());
    }
    let annotations = records(pkg.get("annotations"), "annotations")?;
    let (old, mut kept) = split(&annotations, |comment| {
        is_statement(comment) || is_maintenance_statement(comment)
    });
    let comments = evidence
        .iter()
        .map(statement)
        .chain(unmaintained.iter().map(maintenance_statement));
    kept.extend(comments.map(|comment| annotation(&old, comment, timestamp)));
    if let Some(fields) = pkg.as_object_mut() {
        fields.insert("annotations".to_owned(), kept.into());
    }
    Ok(())
}

/// Replace the Ebb prediction annotation of an SPDX 2.3 package; `None` leaves existing ones untouched.
pub fn annotate_prediction_spdx2(
    pkg: &mut Value,
    prediction: &PredictionWrite,
    timestamp: &str,
) -> Result<(), EbbError> {
    let Some(prediction) = prediction else {
        return Ok(());
    };
    let annotations = records(pkg.get("annotations"), "annotations")?;
    let (old, mut retained) = split(&annotations, is_prediction_statement);
    if old.is_empty() && prediction.is_none() {
        return Ok(());
    }
    if let Some(prediction) = prediction {
        let comment = prediction_statement(prediction);
        retained.push(annotation(&old, comment, timestamp));
    }
    if let Some(fields) = pkg.as_object_mut() {
        fields.insert("annotations".to_owned(), retained.into());
    }
    Ok(())
}

fn creation_info(created: &str, version: &str) -> Value {
    json!({ "type": "CreationInfo", "specVersion": version, "createdBy": [AUTHOR], "created": created })
}

fn references(value: Option<&Value>) -> Vec<Value> {
    match value {
        None => Vec::new(),
        Some(Value::Array(items)) => items.clone(),
        Some(value) => vec![value.clone()],
    }
}

fn member_id(value: &Value) -> Option<&Value> {
    if value.is_object() {
        value
            .get("spdxId")
            .filter(|id| !id.is_null())
            .or_else(|| value.get("@id"))
    } else {
        Some(value)
    }
}

fn refresh_membership(node: &mut Value, old: &[Value], annotations: &[Value]) {
    if !spdx_has_type(node, "SpdxDocument") || node.get("element").is_none() {
        return;
    }
    let original = references(node.get("element"));
    let roots = references(node.get("rootElement"));
    let subjects: Vec<Option<&Value>> = original.iter().chain(&roots).map(member_id).collect();
    let desired: Vec<&Value> = annotations
        .iter()
        .filter(|found| subjects.contains(&found.get("subject")))
        .filter_map(|found| found.get("spdxId"))
        .collect();
    let obsolete: Vec<Option<&Value>> = old
        .iter()
        .map(|found| found.get("spdxId"))
        .filter(|id| !id.is_some_and(|id| desired.contains(&id)))
        .collect();
    let mut members: Vec<Value> = original
        .iter()
        .filter(|member| !obsolete.contains(&member_id(member)))
        .cloned()
        .collect();
    if !desired.is_empty() {
        let present: IndexSet<String> = members
            .iter()
            .filter_map(member_id)
            .filter_map(Value::as_str)
            .map(str::to_owned)
            .collect();
        let author = Value::from(AUTHOR);
        for id in std::iter::once(&author).chain(desired.iter().copied()) {
            if !id.as_str().is_some_and(|id| present.contains(id)) {
                members.push(id.clone());
            }
        }
    }
    if members != original
        && let Some(fields) = node.as_object_mut()
    {
        fields.insert("element".to_owned(), members.into());
    }
}

fn is_owned_annotation(
    entry: &Value,
    prefix: &str,
    owned: impl Fn(Option<&Value>) -> bool,
) -> bool {
    entry["type"] == "Annotation"
        && entry["annotationType"] == "other"
        && entry["contentType"] == "application/json"
        && entry["spdxId"]
            .as_str()
            .is_some_and(|id| id.starts_with(prefix))
        && owned(entry.get("statement"))
        && entry["creationInfo"]["createdBy"]
            .as_array()
            .is_some_and(|by| by.iter().any(|author| author == AUTHOR))
}

/// The annotations of an SPDX 3 graph being rebuilt.
pub struct Spdx3Annotations {
    old: Vec<Value>,
    annotations: Vec<Value>,
    version: String,
    timestamp: String,
}

pub fn spdx3_annotations(
    graph: &[Value],
    version: &str,
    timestamp: &str,
    predictions: bool,
) -> Spdx3Annotations {
    let old = graph
        .iter()
        .filter(|entry| {
            is_owned_annotation(entry, ANNOTATION_PREFIX, is_statement)
                || is_owned_annotation(entry, UNMAINTAINED_PREFIX, is_maintenance_statement)
                || predictions
                    && is_owned_annotation(entry, PREDICTION_PREFIX, is_prediction_statement)
        })
        .cloned()
        .collect();
    Spdx3Annotations {
        old,
        annotations: Vec::new(),
        version: version.to_owned(),
        timestamp: timestamp.to_owned(),
    }
}

impl Spdx3Annotations {
    fn annotate(&mut self, spdx_id: String, subject: &str, payload: String) {
        let created = self
            .old
            .iter()
            .find(|found| {
                found["spdxId"] == spdx_id.as_str() && found["statement"] == payload.as_str()
            })
            .and_then(|found| found["creationInfo"]["created"].as_str())
            .unwrap_or(&self.timestamp);
        let info = creation_info(created, &self.version);
        self.annotations.push(json!({
            "type": "Annotation",
            "spdxId": spdx_id,
            "annotationType": "other",
            "contentType": "application/json",
            "subject": subject,
            "statement": payload,
            "creationInfo": info,
        }));
    }

    pub fn add(
        &mut self,
        pkg: &Value,
        evidence: &[Evidence],
        unmaintained: &[Value],
        prediction: &PredictionWrite,
    ) {
        let Some(subject) = pkg["spdxId"].as_str().filter(|id| id.contains(':')) else {
            return;
        };
        let id = js::encode_uri_component(subject);
        if let Some(Some(prediction)) = prediction {
            let payload = prediction_statement(prediction);
            self.annotate(format!("{PREDICTION_PREFIX}{id}"), subject, payload);
        }
        for entry in evidence {
            let rule = js::encode_uri_component(&entry.rule_id);
            let spdx_id = format!("{ANNOTATION_PREFIX}{id}:{rule}");
            self.annotate(spdx_id, subject, statement(entry));
        }
        for item in unmaintained {
            let url = js::encode_uri_component(&js_string(item["source"].get("url")));
            let key = format!("{}:{url}", js_string(item.get("kind")));
            let spdx_id = format!("{UNMAINTAINED_PREFIX}{id}:{key}");
            self.annotate(spdx_id, subject, maintenance_statement(item));
        }
    }

    /// The new graph, or `None` when there is nothing to add or remove.
    pub fn finish(&self, graph: &[Value]) -> Option<Vec<Value>> {
        if self.old.is_empty() && self.annotations.is_empty() {
            return None;
        }
        let mut retained: Vec<Value> = graph
            .iter()
            .filter(|element| !self.old.contains(element))
            .cloned()
            .collect();
        if !self.annotations.is_empty()
            && !retained.iter().any(|element| element["spdxId"] == AUTHOR)
        {
            retained.push(json!({
                "type": "SoftwareAgent",
                "spdxId": AUTHOR,
                "name": "Ebb",
                "creationInfo": creation_info(&self.timestamp, &self.version),
            }));
        }
        for node in &mut retained {
            refresh_membership(node, &self.old, &self.annotations);
        }
        retained.extend(self.annotations.iter().cloned());
        Some(retained)
    }
}
