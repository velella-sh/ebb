//! Ported from `src/dependency-tree/cargo.ts`.

use std::collections::{HashMap, HashSet};

use serde_json::Value;

/// A dependency that a feature request activates, or the reason it stays out of the tree.
#[derive(Debug)]
pub struct CargoEdge {
    pub name: String,
    pub range: String,
    pub features: Vec<String>,
    pub reason: Option<&'static str>,
}

fn text(value: &Value) -> &str {
    value.as_str().unwrap_or_default()
}

fn strings(value: &Value) -> impl Iterator<Item = String> {
    value
        .as_array()
        .into_iter()
        .flatten()
        .map(|item| text(item).to_owned())
}

fn dependencies(data: &Value) -> impl Iterator<Item = &Value> {
    data["dependencies"].as_array().into_iter().flatten()
}

/// `alias || name`.
fn key_of(dependency: &Value) -> &str {
    Some(text(&dependency[2]))
        .filter(|alias| !alias.is_empty())
        .unwrap_or_else(|| text(&dependency[0]))
}

/// The requested features that can change what a release depends on.
pub fn cargo_request(data: &Value, requested: &[String]) -> Vec<String> {
    requested
        .iter()
        .filter(|feature| {
            data["features"].get(feature.as_str()).is_some()
                || dependencies(data)
                    .any(|item| item[3] == true && key_of(item) == feature.as_str())
        })
        .cloned()
        .collect()
}

/// Cargo's feature rules applied to one release.
pub fn cargo_edges(data: &Value, requested: &[String]) -> Vec<CargoEdge> {
    let mut active = HashSet::new();
    let mut forwarded: HashMap<String, Vec<String>> = HashMap::new();
    let mut visited = HashSet::new();
    let mut pending = requested.to_vec();
    let declared = |name: &str| data["features"].get(name);
    while let Some(feature) = pending.pop() {
        if !visited.insert(feature.clone()) {
            continue;
        }
        if let Some((owner, rest)) = feature.split_once('/') {
            // `name/feature` also activates the dependency; `name?/feature` only forwards the feature.
            let weak = owner.strip_suffix('?');
            let owner = weak.unwrap_or(owner);
            if weak.is_none() {
                active.insert(owner.to_owned());
                if declared(owner).is_some() {
                    pending.push(owner.to_owned());
                }
            }
            forwarded
                .entry(owner.to_owned())
                .or_default()
                .push(rest.to_owned());
        } else if let Some(name) = feature.strip_prefix("dep:") {
            active.insert(name.to_owned());
        } else if let Some(members) = declared(&feature) {
            pending.extend(strings(members));
        } else {
            active.insert(feature);
        }
    }
    dependencies(data)
        .map(|item| {
            let key = key_of(item);
            let reason = if item[4] == true {
                Some("cargo-target")
            } else if item[3] == true && !active.contains(key) {
                Some("cargo-optional")
            } else {
                None
            };
            let mut features: Vec<String> = strings(&item[6]).collect();
            features.extend(forwarded.get(key).into_iter().flatten().cloned());
            if item[5] == true {
                features.push("default".to_owned());
            }
            CargoEdge {
                name: text(&item[0]).to_owned(),
                range: text(&item[1]).to_owned(),
                features,
                reason,
            }
        })
        .collect()
}
