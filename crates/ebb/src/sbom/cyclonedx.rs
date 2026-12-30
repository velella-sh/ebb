//! Ported from `src/sbom/cyclonedx.ts`.

use std::collections::VecDeque;

use indexmap::IndexSet;
use serde_json::{Value, json};

use super::index::EnrichSbomOptions;
use super::model::{
    Evidence, PROFILE_PREFIX, SbomRelease, SbomSummary, UNMAINTAINED_PROFILE, enrichment_release,
    evidence_comment, evidence_for, is_ebb_reference, previous_value, records,
};
use super::predictions::{PREDICTION_PROFILE, PredictionWrite, prediction_for};
use crate::errors::EbbError;
use crate::validate::js;

const END_OF_LIFE: &str = "cdx:lifecycle:milestone:endOfLife";
const END_OF_SUPPORT: &str = "cdx:lifecycle:milestone:endOfSupport";
const SOURCE_COMMENT: &str = "Ebb lifecycle source";
const PROPERTY_MARKER: &str = "; ebb:lifecycle:properties ";

fn owned(records: Vec<&Value>) -> Vec<Value> {
    records.into_iter().cloned().collect()
}

fn owned_properties(reference: &Value) -> Vec<Value> {
    let Some((_, text)) = reference["comment"]
        .as_str()
        .and_then(|comment| comment.split_once(PROPERTY_MARKER))
    else {
        return Vec::new();
    };
    let Ok(parsed) = js::parse(text) else {
        return Vec::new();
    };
    let names = ["ruleId", "evidenceUrl", "replacement"];
    records(Some(&parsed), "owned properties")
        .unwrap_or_default()
        .into_iter()
        .filter(|property| {
            property["name"].as_str().is_some_and(|name| {
                name.strip_prefix(PROFILE_PREFIX)
                    .is_some_and(|key| names.contains(&key))
            }) && property["value"].is_string()
        })
        .cloned()
        .collect()
}

fn same(property: &Value, name: &str, value: &Value) -> bool {
    property["name"] == name && property.get("value") == Some(value)
}

fn enrich_component(
    component: &mut Value,
    summary: &mut SbomSummary,
    kind: &str,
    options: &EnrichSbomOptions<'_>,
    release: Option<&SbomRelease>,
) -> Result<(), EbbError> {
    let (evidence, unmaintained) = evidence_for(component, release, summary, options.ebb)?;
    let statements = unmaintained
        .iter()
        .map(|item| js::stringify(item, 0))
        .collect();
    write_properties(component, UNMAINTAINED_PROFILE, statements)?;
    let refs = owned(records(
        component.get("externalReferences"),
        "externalReferences",
    )?);
    let old: Vec<&Value> = refs
        .iter()
        .filter(|found| {
            found["type"] == kind && is_ebb_reference(found.get("url"), found.get("comment"))
        })
        .collect();
    let retained: Vec<Value> = refs
        .iter()
        .filter(|found| {
            !old.contains(found) && !(found["type"] == kind && found["comment"] == SOURCE_COMMENT)
        })
        .cloned()
        .collect();
    if evidence.is_empty() && retained.len() == refs.len() {
        return Ok(());
    }

    let mut properties = owned(records(component.get("properties"), "properties")?);
    for reference in &old {
        let milestones = [END_OF_LIFE, END_OF_SUPPORT].iter().filter_map(|name| {
            previous_value(reference, name).map(|value| json!({ "name": name, "value": value }))
        });
        for previous in milestones.chain(owned_properties(reference)) {
            let found = properties.iter().position(|property| {
                property.get("name") == previous.get("name")
                    && property.get("value") == previous.get("value")
            });
            if let Some(at) = found {
                properties.remove(at);
            }
        }
    }

    let added: Vec<Value> = evidence
        .iter()
        .map(|entry| added_reference(entry, kind, &mut properties))
        .collect();

    let Some(fields) = component.as_object_mut() else {
        return Ok(());
    };
    if !properties.is_empty() || fields.contains_key("properties") {
        fields.insert("properties".to_owned(), properties.into());
    }
    let known: Vec<Option<&Value>> = retained
        .iter()
        .chain(&added)
        .filter(|found| found["type"] == kind)
        .map(|found| found.get("url"))
        .collect();
    let mut urls = IndexSet::new();
    for entry in &evidence {
        urls.extend(entry.evidence_urls.iter().filter_map(Value::as_str));
    }
    let sources: Vec<Value> = urls
        .into_iter()
        .filter(|url| !known.iter().any(|found| found.is_some_and(|v| v == url)))
        .map(|url| json!({ "type": kind, "url": url, "comment": SOURCE_COMMENT }))
        .collect();
    let all: Vec<Value> = retained.into_iter().chain(added).chain(sources).collect();
    fields.insert("externalReferences".to_owned(), all.into());
    Ok(())
}

/// Adds the properties of one finding and returns its external reference.
fn added_reference(entry: &Evidence, kind: &str, properties: &mut Vec<Value>) -> Value {
    let name = match entry.event.as_str() {
        "end-of-support" => Some(END_OF_SUPPORT),
        "end-of-life" | "scheduled-end-of-life" => Some(END_OF_LIFE),
        _ => None,
    };
    let mut writes = Vec::new();
    if let (Some(name), Some(date)) = (name, &entry.date)
        && !properties.iter().any(|property| property["name"] == name)
    {
        properties.push(json!({ "name": name, "value": date }));
        writes.push(format!("{name}={}", crate::registry::js_string(Some(date))));
    }
    let mut profile = vec![("ruleId", Value::from(entry.rule_id.clone()))];
    for url in &entry.evidence_urls {
        let value = json!({ "ruleId": entry.rule_id, "url": url });
        profile.push(("evidenceUrl", js::stringify(&value, 0).into()));
    }
    if let Some(Value::Object(replacement)) = &entry.replacement {
        let mut value = serde_json::Map::new();
        value.insert("ruleId".to_owned(), entry.rule_id.clone().into());
        value.extend(replacement.clone());
        profile.push(("replacement", js::stringify(&value.into(), 0).into()));
    }
    let added: Vec<Value> = profile
        .into_iter()
        .map(|(key, value)| (format!("{PROFILE_PREFIX}{key}"), value))
        .filter(|(name, value)| {
            !properties
                .iter()
                .any(|property| same(property, name, value))
        })
        .map(|(name, value)| json!({ "name": name, "value": value }))
        .collect();
    properties.extend(added.iter().cloned());
    let ownership = if added.is_empty() {
        String::new()
    } else {
        format!("{PROPERTY_MARKER}{}", js::stringify(&added.into(), 0))
    };
    let comment = evidence_comment(entry, &writes) + &ownership;
    json!({ "type": kind, "url": entry.url, "comment": comment })
}

/// Replace every property of one Ebb-owned name, leaving the component untouched when there is nothing to do.
fn write_properties(
    component: &mut Value,
    name: &str,
    values: Vec<String>,
) -> Result<(), EbbError> {
    let properties = records(component.get("properties"), "properties")?;
    let count = properties.len();
    let mut retained: Vec<Value> = properties
        .into_iter()
        .filter(|property| property["name"] != name)
        .cloned()
        .collect();
    if retained.len() == count && values.is_empty() {
        return Ok(());
    }
    retained.extend(
        values
            .into_iter()
            .map(|value| json!({ "name": name, "value": value })),
    );
    if let Some(fields) = component.as_object_mut() {
        fields.insert("properties".to_owned(), retained.into());
    }
    Ok(())
}

fn write_prediction(component: &mut Value, prediction: PredictionWrite) -> Result<(), EbbError> {
    let Some(prediction) = prediction else {
        return Ok(());
    };
    let values = prediction.map(|found| js::stringify(&found, 0));
    write_properties(component, PREDICTION_PROFILE, values.into_iter().collect())
}

/// The JSON pointers of the objects in the array at `pointer.key`.
fn children(node: &Value, pointer: &str, key: &str, name: &str) -> Result<Vec<String>, EbbError> {
    let count = records(node.get(key), name)?.len();
    Ok((0..count)
        .map(|index| format!("{pointer}/{key}/{index}"))
        .collect())
}

pub fn enrich_cyclone_dx(
    document: &mut Value,
    summary: &mut SbomSummary,
    options: &EnrichSbomOptions<'_>,
) -> Result<(), EbbError> {
    let kind = if document["specVersion"] == "1.3" || document["specVersion"] == "1.4" {
        "documentation"
    } else {
        "evidence"
    };
    let mut queue: VecDeque<String> = children(document, "", "components", "components")?.into();
    if document["metadata"]["component"].is_object() {
        queue.push_front("/metadata/component".to_owned());
    }

    while let Some(pointer) = queue.pop_front() {
        let Some(component) = document.pointer_mut(&pointer) else {
            continue;
        };
        let release = enrichment_release(
            component.get("purl"),
            component.get("version"),
            &[component.get("cpe")],
        )?;
        enrich_component(component, summary, kind, options, release.as_ref())?;
        let prediction =
            prediction_for(release.as_ref(), options.ebb.is_some(), options.predictions)?;
        write_prediction(component, prediction)?;
        queue.extend(children(component, &pointer, "components", "components")?);
        if component["pedigree"].is_object() {
            let at = format!("{pointer}/pedigree");
            for key in ["ancestors", "descendants", "variants"] {
                let name = format!("pedigree.{key}");
                queue.extend(children(&component["pedigree"], &at, key, &name)?);
            }
        }
    }
    Ok(())
}
