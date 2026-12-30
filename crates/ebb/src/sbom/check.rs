//! Ported from `src/sbom/check.ts`.

use serde_json::{Map, Value, json};

use super::index::SbomFormat;
use super::model::release_of;
use super::predictions::prediction_for;
use super::read::{SbomComponent, read_sbom};
use crate::check_all_core::check_all;
use crate::check_core::CheckOptions;
use crate::create::EbbInstance;
use crate::errors::EbbError;
use crate::types::result::CheckAllItem;

#[derive(Default)]
pub struct CheckSbomOptions<'a> {
    pub format: Option<SbomFormat>,
    /// A caller-owned, offline Ebb instance. Predictions are omitted for it.
    pub ebb: Option<&'a EbbInstance>,
}

/// Check every identifiable component with `checkAll` and keep each result attached to its component.
pub fn check_sbom(input: &Value, options: &CheckSbomOptions<'_>) -> Result<Value, EbbError> {
    let read = read_sbom(input, options.format)?;
    let mut identified = Vec::new();
    let mut unidentified = Vec::new();
    for component in &read.components {
        let purl = component.purl.clone().map(Value::from);
        let version = component.version.clone().map(Value::from);
        match release_of(purl.as_ref(), version.as_ref())? {
            Some(identity) => identified.push((component, identity)),
            None => unidentified.push(component),
        }
    }
    let items: Vec<CheckAllItem> = identified
        .iter()
        .map(|(_, identity)| CheckAllItem {
            purl: identity.canonical.clone(),
            version: identity.release.clone(),
        })
        .collect();
    let mut outcome = match options.ebb {
        Some(ebb) => ebb.check_all(&items),
        None => check_all(&items, &CheckOptions::default()),
    };
    let mut found = identified.iter().enumerate().peekable();
    let mut components = Vec::new();
    for component in &read.components {
        let mut out = Map::new();
        out.insert("component".to_owned(), component.to_value());
        if let Some((index, (_, identity))) =
            found.next_if(|(_, (other, _))| std::ptr::eq(*other, component))
        {
            out.insert("purl".to_owned(), identity.canonical.clone().into());
            out.insert("release".to_owned(), identity.release.clone().into());
            out.insert("result".to_owned(), outcome["results"][index].take());
            let prediction = prediction_for(Some(identity), options.ebb.is_some(), true)?;
            if let Some(Some(prediction)) = prediction {
                out.insert("prediction".to_owned(), prediction);
            }
        }
        components.push(Value::Object(out));
    }
    let unidentified: Vec<Value> = unidentified
        .into_iter()
        .map(SbomComponent::to_value)
        .collect();
    Ok(json!({
        "format": read.format.as_str(),
        "specVersion": read.spec_version,
        "components": components,
        "summary": outcome["summary"].take(),
        "unidentified": unidentified,
    }))
}
