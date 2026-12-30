//! Ported from `src/export/cle.ts`.

use indexmap::{IndexMap, IndexSet};
use serde_json::{Map, Value, json};

use crate::data::load::BUNDLED_ECOSYSTEMS;
use crate::data::loader::DataLoader;
use crate::data_source::{ActiveData, get_active_data_sync};
use crate::errors::EbbError;
use crate::purl::{js_cmp, parse_purl, purl_identity};
use crate::registry::{check_registry_v2, js_string};
use crate::vers::{parse_vers, validate_vers_versions};

pub const CLE_SCHEMA: &str = "https://tc54.org/schemas/cle/cle-1.0.0.schema.json";

fn support_program(event: &str) -> Option<(&'static str, &'static str)> {
    match event {
        "end-of-support" => Some((
            "ebb",
            "Standard support under the publisher's documented policy.",
        )),
        "end-of-active-support" => Some(("ebb-active", "The publisher's active support program.")),
        "end-of-extended-support" => {
            Some(("ebb-extended", "The publisher's extended support program."))
        }
        _ => None,
    }
}

fn text(value: &Value) -> &str {
    value.as_str().unwrap_or_default()
}

fn exact_successor(rule: &Value) -> Result<Option<String>, EbbError> {
    if rule["x-cle"]["supersession"] != true {
        return Ok(None);
    }
    let mut versions = IndexSet::new();
    for replacement in rule["replacements"].as_array().into_iter().flatten() {
        let purl = text(&replacement["purl"]);
        if replacement["kind"] != "successor" || purl_identity(purl)? != text(&rule["purl"]) {
            continue;
        }
        let version = parse_purl(purl)?.version.filter(|v| !v.is_empty());
        let Some(range) = replacement["vers"].as_str().filter(|v| !v.is_empty()) else {
            versions.extend(version);
            continue;
        };
        let range = parse_vers(range)?;
        if let [constraint] = range.constraints.as_slice()
            && constraint.comparator == crate::vers::Comparator::Equal
            && version.as_ref().is_none_or(|v| *v == constraint.version)
        {
            validate_vers_versions(&range)?;
            versions.insert(constraint.version.clone());
        }
    }
    // CLE carries one version only. Keep an ambiguous successor in its original rule.
    Ok((versions.len() == 1).then(|| versions.pop()).flatten())
}

/// A snapshot's IDs are local to that snapshot, in first-observed order.
fn cle_document(identifier: &str, rules: &[&Value]) -> Result<(Option<Value>, usize), EbbError> {
    let observed = |rule: &Value| {
        format!(
            "{}/{}",
            text(&rule["provenance"]["observedAt"]),
            text(&rule["id"])
        )
    };
    let mut group = rules.to_vec();
    group.sort_by(|a, b| js_cmp(&observed(a), &observed(b)));
    let mut events: Vec<Value> = Vec::new();
    let mut definitions: IndexMap<String, Value> = IndexMap::new();
    let mut skipped = 0;
    let mut reviewed_through = String::new();
    for rule in group {
        let symbol = rule["usage"]
            .as_array()
            .is_some_and(|list| list.iter().any(|usage| usage["kind"] == "symbol"));
        let deadline = text(&rule["deadline"]);
        if deadline.is_empty() || rule["confidence"] == "tentative" || symbol {
            skipped += 1;
            continue;
        }
        let observed_at = js_string(rule["provenance"].get("observedAt"));
        let push = |events: &mut Vec<Value>, kind: &str, extra: Option<(&str, &str)>| {
            let mut event = Map::new();
            let range = json!([{ "range": rule["vers"] }]);
            event.insert(
                "effective".to_owned(),
                format!("{deadline}T00:00:00Z").into(),
            );
            event.insert(
                "published".to_owned(),
                format!("{observed_at}T00:00:00Z").into(),
            );
            event.insert("versions".to_owned(), range);
            event.insert("id".to_owned(), (events.len() + 1).into());
            event.insert("type".to_owned(), kind.into());
            if let Some((key, value)) = extra {
                event.insert(key.to_owned(), value.into());
            }
            events.push(event.into());
        };
        let event = text(&rule["event"]);
        let source = rule["sources"][0]["url"].as_str().filter(|s| !s.is_empty());
        let initial = events.len();
        if let (Some((program, description)), Some(source)) = (support_program(event), source) {
            let key = format!("{program}/{source}");
            let id = if let Some(found) = definitions.get(&key) {
                text(&found["id"]).to_owned()
            } else {
                let prefix = format!("{program}-policy-");
                let same = definitions
                    .values()
                    .filter(|item| {
                        let id = text(&item["id"]);
                        id == program || id.starts_with(&prefix)
                    })
                    .count();
                let id = if same > 0 {
                    format!("{prefix}{}", same + 1)
                } else {
                    program.to_owned()
                };
                let definition = json!({ "id": id, "description": description, "url": source });
                definitions.insert(key, definition);
                id
            };
            push(&mut events, "endOfSupport", Some(("supportId", &id)));
        } else if matches!(event, "end-of-life" | "scheduled-end-of-life")
            && rule["x-cle"]["terminal"] == true
        {
            push(&mut events, "endOfLife", None);
        }
        if let Some(successor) = exact_successor(rule)? {
            let extra = Some(("supersededByVersion", successor.as_str()));
            push(&mut events, "supersededBy", extra);
        }
        let reviewed = text(&rule["provenance"]["reviewedAt"]);
        if events.len() == initial {
            skipped += 1;
        } else if reviewed > reviewed_through.as_str() {
            reviewed_through = reviewed.to_owned();
        }
    }
    if events.is_empty() {
        return Ok((None, skipped));
    }
    events.reverse();
    let mut document = Map::new();
    document.insert("$schema".to_owned(), CLE_SCHEMA.into());
    document.insert("identifier".to_owned(), identifier.into());
    document.insert(
        "updatedAt".to_owned(),
        format!("{reviewed_through}T00:00:00Z").into(),
    );
    document.insert("events".to_owned(), events.into());
    if !definitions.is_empty() {
        let support: Vec<Value> = definitions.into_values().collect();
        document.insert("definitions".to_owned(), json!({ "support": support }));
    }
    Ok((Some(document.into()), skipped))
}

/// Projects dated component rules into deterministic CLE snapshots: `{ documents, skipped }`.
pub fn export_cle(rules: &[Value]) -> Result<Value, EbbError> {
    let mut groups: IndexMap<&str, Vec<&Value>> = IndexMap::new();
    for rule in rules {
        groups.entry(text(&rule["purl"])).or_default().push(rule);
    }
    groups.sort_by(|a, _, b, _| js_cmp(a, b));
    let mut documents = Vec::new();
    let mut skipped = 0;
    for (identifier, group) in groups {
        let (document, missed) = cle_document(identifier, &group)?;
        skipped += missed;
        documents.extend(document);
    }
    Ok(json!({ "documents": documents, "skipped": skipped }))
}

/// Reads every registry from the same offline, optionally pinned data source as scans.
pub fn export_active_cle(data: Option<&ActiveData>) -> Result<Value, EbbError> {
    let owned;
    let active = match data {
        Some(data) => data,
        None => {
            owned = get_active_data_sync()?;
            &owned
        }
    };
    let mut rules = Vec::new();
    for ecosystem in BUNDLED_ECOSYSTEMS {
        let registry = active.read(&format!("registry/{ecosystem}.json"))?;
        check_registry_v2(&registry)?;
        rules.extend(registry["rules"].as_array().into_iter().flatten().cloned());
    }
    export_cle(&rules)
}
