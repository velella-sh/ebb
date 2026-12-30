//! Ported from `tools/importers/diff.ts`: exactly what an importer's drafts would change.
//!
//! Applying a draft overlays the fields the importer sets. A rule is removed only when this importer
//! drafted it before and no longer does.

use super::canonical::canonical_rule;
use crate::recording::sha256;
use crate::{Error, Result, output};
use indexmap::{IndexMap, IndexSet};
use serde_json::{Map, Value, json};
use std::path::Path;
use velella_ebb::purl::parse_purl;
use velella_ebb::purl_alias_data::CANONICAL_ALIASES;
use velella_ebb::registry::validate_registry_v2;
use velella_ebb::validate::js::{locale_compare, stringify};

pub const ACKNOWLEDGED_FILE: &str = "tools/importers/acknowledged.json";

/// Draft rules a reviewer accepted as different from the registry, keyed `<importer>:<rule id>`.
pub type Acknowledged = IndexMap<String, String>;

fn text<'a>(value: &'a Value, key: &str) -> &'a str {
    value[key].as_str().unwrap_or_default()
}

fn list<'a>(value: &'a Value, key: &str) -> &'a [Value] {
    value[key].as_array().map_or(&[], Vec::as_slice)
}

fn without(value: &Value, keys: &[&str]) -> Map<String, Value> {
    let mut object = value.as_object().cloned().unwrap_or_default();
    for key in keys {
        object.shift_remove(*key);
    }
    object
}

fn hash_fields(fields: Map<String, Value>) -> String {
    let canonical = Value::Object(canonical_rule(fields));
    sha256(stringify(&canonical, 0).as_bytes())[..16].to_owned()
}

fn deadline_evidence(value: &Value) -> Value {
    if value.is_null() {
        return Value::Null;
    }
    let mut out = Map::new();
    for key in ["reason", "source"] {
        if let Some(part) = value.get(key) {
            out.insert(key.to_owned(), part.clone());
        }
    }
    Value::Object(out)
}

fn undated_sources(rule: &Value) -> Value {
    list(rule, "sources")
        .iter()
        .map(|source| Value::Object(without(source, &["accessedAt"])))
        .collect()
}

/// A stable digest of a draft's claims and sources, without review and retrieval metadata.
pub fn fingerprint(rule: &Value) -> String {
    let mut fields = without(rule, &["provenance", "sources"]);
    if rule.get("noDeadline").is_some_and(|d| !d.is_null()) {
        fields.insert(
            "noDeadline".to_owned(),
            deadline_evidence(&rule["noDeadline"]),
        );
    }
    fields.insert("sources".to_owned(), undated_sources(rule));
    hash_fields(fields)
}

fn generic(canonical: &str) -> bool {
    parse_purl(canonical).is_ok_and(|parsed| parsed.kind == "generic")
}

/// Acknowledgements recorded before the canonical PURL switch hash the legacy generic keys.
fn with_legacy_purls(rule: &Value) -> Value {
    let legacy: IndexMap<&str, &str> = CANONICAL_ALIASES
        .iter()
        .filter(|(canonical, _)| !generic(canonical))
        .map(|(canonical, legacy)| (*canonical, *legacy))
        .collect();
    let swap = |entry: &mut Value| {
        if let Some(to) = entry["purl"].as_str().and_then(|purl| legacy.get(purl)) {
            entry["purl"] = json!(to);
        }
    };
    let mut rule = rule.clone();
    swap(&mut rule);
    if let Some(entries) = rule.get_mut("replacements").and_then(Value::as_array_mut) {
        entries.iter_mut().filter(|e| e.is_object()).for_each(swap);
    }
    rule
}

fn agrees_with_acknowledgement(rule: &Value, acknowledged: Option<&String>) -> bool {
    let Some(acknowledged) = acknowledged else {
        return false;
    };
    [rule.clone(), with_legacy_purls(rule)]
        .iter()
        .any(|candidate| {
            if *acknowledged == fingerprint(candidate) {
                return true;
            }
            // The original hashes of existing acknowledgements still hold.
            let rest = without(candidate, &["provenance", "sources"]);
            [candidate["sources"].clone(), undated_sources(candidate)]
                .into_iter()
                .any(|sources| {
                    let mut fields = rest.clone();
                    fields.insert("sources".to_owned(), sources);
                    *acknowledged == hash_fields(fields)
                })
        })
}

/// The acknowledgements file; none when it is absent.
pub fn load_acknowledged(path: &Path) -> Result<Acknowledged> {
    let text = match std::fs::read_to_string(path) {
        Ok(text) => text,
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => return Ok(Default::default()),
        Err(error) => return Err(error.into()),
    };
    let parsed: Value = serde_json::from_str(&text)?;
    Ok(match parsed.get("acknowledged") {
        Some(entries) => serde_json::from_value(entries.clone())?,
        None => Default::default(),
    })
}

fn source_change(before: &[Value], after: &[Value]) -> Value {
    let by_url = |sources: &[Value]| -> IndexMap<String, Value> {
        sources
            .iter()
            .map(|s| (text(s, "url").to_owned(), s.clone()))
            .collect()
    };
    let (old, new) = (by_url(before), by_url(after));
    let missing_from = |sources: &[Value], other: &IndexMap<String, Value>| {
        let mut out: Vec<Value> = sources
            .iter()
            .filter(|s| !other.contains_key(text(s, "url")))
            .cloned()
            .collect();
        out.sort_by(|a, b| locale_compare(text(a, "url"), text(b, "url")));
        out
    };
    let added = missing_from(after, &old);
    let removed = missing_from(before, &new);
    let mut entries: Vec<_> = new.iter().collect();
    entries.sort_by(|(a, _), (b, _)| locale_compare(a, b));
    let retitled: Vec<Value> = entries
        .iter()
        .filter_map(|(url, source)| {
            let previous = old.get(*url)?;
            (previous["title"] != source["title"]).then(
                || json!({ "url": url, "before": previous["title"], "after": source["title"] }),
            )
        })
        .collect();
    if added.len() + removed.len() + retitled.len() == 0 {
        Value::Null
    } else {
        json!({ "added": added, "removed": removed, "retitled": retitled })
    }
}

const DATE_FIELDS: [&str; 1] = ["deadline"];
const NOT_COMPARED: [&str; 4] = ["id", "provenance", "sources", "deadline"];

fn rule_change(existing: &Value, draft: &Value) -> Option<Value> {
    let change =
        |field: &str| json!({ "field": field, "before": existing[field], "after": draft[field] });
    let dates: Vec<Value> = DATE_FIELDS
        .iter()
        .filter(|f| draft.get(**f).is_some() && existing.get(**f) != draft.get(**f))
        .map(|f| change(f))
        .collect();
    let sources = source_change(list(existing, "sources"), list(draft, "sources"));
    let mut fields = Vec::new();
    for key in canonical_rule(draft.as_object().cloned().unwrap_or_default()).keys() {
        let key = key.as_str();
        if NOT_COMPARED.contains(&key)
            || (key == "noSuccessor" && existing.get("replacements").is_some())
            || (key == "noDeadline"
                && deadline_evidence(&existing["noDeadline"])
                    == deadline_evidence(&draft["noDeadline"]))
        {
            continue;
        }
        if existing.get(key) != draft.get(key) {
            fields.push(change(key));
        }
    }
    (!dates.is_empty() || !fields.is_empty() || !sources.is_null())
        .then(|| json!({ "id": draft["id"], "dates": dates, "sources": sources, "fields": fields }))
}

fn spread(target: &mut Map<String, Value>, source: &Value) {
    for (key, value) in source.as_object().into_iter().flatten() {
        target.insert(key.clone(), value.clone());
    }
}

/// Overlays the importer's fields, keeping archive metadata of sources the draft still cites.
pub fn overlay_draft(current: Option<&Value>, draft: &Value) -> Value {
    let empty = Value::Null;
    let current = current.unwrap_or(&empty);
    let sources: IndexMap<&str, &Value> = list(current, "sources")
        .iter()
        .map(|s| (text(s, "url"), s))
        .collect();
    let observation = without(&draft["provenance"], &["reviewers", "checks"]);
    let mut merged = Map::new();
    spread(&mut merged, current);
    spread(&mut merged, draft);
    let cited: Vec<Value> = list(draft, "sources")
        .iter()
        .map(|source| {
            let mut out = Map::new();
            if let Some(previous) = sources.get(text(source, "url")) {
                spread(&mut out, previous);
            }
            spread(&mut out, source);
            Value::Object(out)
        })
        .collect();
    merged.insert("sources".to_owned(), Value::Array(cited));
    let mut provenance = Map::new();
    spread(&mut provenance, &current["provenance"]);
    spread(&mut provenance, &Value::Object(observation));
    let observed = Some(&current["provenance"]["observedAt"])
        .filter(|v| !v.is_null())
        .unwrap_or(&draft["provenance"]["observedAt"]);
    provenance.insert("observedAt".to_owned(), observed.clone());
    merged.insert("provenance".to_owned(), Value::Object(provenance));
    // A new observation can omit a successor without invalidating the verified incumbent.
    if merged.contains_key("replacements") {
        merged.shift_remove("noSuccessor");
    }
    Value::Object(merged)
}

/// The component and versions a rule is about.
pub fn component_range_key(rule: &Value) -> String {
    format!("{} {}", text(rule, "purl"), text(rule, "vers"))
}

/// Stable claim identity for change detection; retrieval dates are ignored.
pub fn support_context_claim_signature(claim: &Value) -> String {
    let mut out = Map::new();
    let mut put = |key: &str, keep: bool| {
        if let Some(value) = claim.get(key).filter(|_| keep) {
            out.insert(key.to_owned(), value.clone());
        }
    };
    let truthy =
        |key: &str| !matches!(claim[key], Value::Null | Value::Bool(false)) && claim[key] != "";
    for key in ["id", "layer", "purl", "vers", "status"] {
        put(key, true);
    }
    put("scope", truthy("scope"));
    put("requiresEntitlement", true);
    for key in ["effectiveFrom", "effectiveTo", "conditions"] {
        put(key, truthy(key));
    }
    out.insert("sources".to_owned(), undated_sources(claim));
    stringify(&Value::Object(out), 0)
}

fn by_id(entries: &[Value]) -> Vec<&Value> {
    let mut sorted: Vec<&Value> = entries.iter().collect();
    sorted.sort_by(|a, b| locale_compare(text(a, "id"), text(b, "id")));
    sorted
}

/// What the drafts would add, change and remove.
pub fn diff_drafts(drafts: &Value, registry: &Value, acknowledged: &Acknowledged) -> Result<Value> {
    if drafts["ecosystem"] != registry["ecosystem"] {
        return Err(Error(format!(
            "Drafts are for \"{}\" but the registry is \"{}\".",
            text(drafts, "ecosystem"),
            text(registry, "ecosystem")
        )));
    }
    let rules = list(registry, "rules");
    let existing: IndexMap<&str, &Value> = rules.iter().map(|r| (text(r, "id"), r)).collect();
    let drafted: IndexSet<&str> = list(drafts, "rules")
        .iter()
        .map(|r| text(r, "id"))
        .collect();
    let (mut added, mut changed, mut unchanged, mut reviewed_ids, mut duplicates) =
        (Vec::new(), Vec::new(), Vec::new(), Vec::new(), Vec::new());
    let mut identities: IndexMap<String, &Value> = IndexMap::new();
    for rule in by_id(rules) {
        identities.entry(component_range_key(rule)).or_insert(rule);
    }
    let importer = text(drafts, "importer");
    for draft in by_id(list(drafts, "rules")) {
        let id = text(draft, "id");
        let reviewed =
            agrees_with_acknowledgement(draft, acknowledged.get(&format!("{importer}:{id}")));
        let Some(current) = existing.get(id) else {
            if reviewed {
                reviewed_ids.push(draft["id"].clone());
                continue;
            }
            added.push(draft.clone());
            if let Some(same) = identities.get(&component_range_key(draft)) {
                duplicates.push(json!({ "draft": id, "existing": same["id"] }));
            }
            continue;
        };
        match rule_change(current, draft) {
            None => unchanged.push(draft["id"].clone()),
            Some(_) if reviewed => reviewed_ids.push(draft["id"].clone()),
            Some(change) => changed.push(change),
        }
    }
    let observed: Option<IndexSet<&str>> = drafts.get("observedPurls").map(|_| {
        list(drafts, "observedPurls")
            .iter()
            .filter_map(Value::as_str)
            .collect()
    });
    let mut removed: Vec<Value> = rules
        .iter()
        .filter(|rule| {
            rule["provenance"]["importer"] == importer
                && !drafted.contains(text(rule, "id"))
                && observed
                    .as_ref()
                    .is_none_or(|seen| seen.contains(text(rule, "purl")))
        })
        .cloned()
        .collect();
    removed.sort_by(|a, b| locale_compare(text(a, "id"), text(b, "id")));
    let mut diff = json!({
        "importer": drafts["importer"],
        "ecosystem": drafts["ecosystem"],
        "added": added,
        "changed": changed,
        "removed": removed,
        "unchanged": unchanged,
        "acknowledged": reviewed_ids,
        "duplicates": duplicates,
    });
    if drafts.get("supportContext").is_some_and(|c| !c.is_null()) {
        let existing: IndexMap<&str, &Value> = list(&registry["supportContext"], "claims")
            .iter()
            .map(|c| (text(c, "id"), c))
            .collect();
        let (mut added, mut changed, mut unchanged) = (Vec::new(), Vec::new(), Vec::new());
        for claim in by_id(list(&drafts["supportContext"], "claims")) {
            match existing.get(text(claim, "id")) {
                None => added.push(claim.clone()),
                Some(current)
                    if support_context_claim_signature(current)
                        == support_context_claim_signature(claim) =>
                {
                    unchanged.push(claim["id"].clone());
                }
                Some(current) => {
                    changed.push(json!({ "id": claim["id"], "before": current, "after": claim }))
                }
            }
        }
        diff["supportContext"] =
            json!({ "added": added, "changed": changed, "unchanged": unchanged });
    }
    Ok(diff)
}

/// Whether applying the drafts would change anything.
pub fn has_changes(diff: &Value) -> bool {
    ["added", "changed", "removed"]
        .iter()
        .any(|key| !list(diff, key).is_empty())
        || ["added", "changed"]
            .iter()
            .any(|key| !list(&diff["supportContext"], key).is_empty())
}

fn show(value: &Value) -> String {
    value
        .as_str()
        .map_or_else(|| stringify(value, 0), str::to_owned)
}

/// A short terminal summary of a diff.
pub fn render_diff_text(diff: &Value) -> String {
    let mut lines = vec![format!(
        "{} → registry/{}.json",
        text(diff, "importer"),
        text(diff, "ecosystem")
    )];
    for rule in list(diff, "added") {
        lines.push(format!(
            "+ {}  ({}, {} {})",
            text(rule, "id"),
            text(rule, "event"),
            text(rule, "purl"),
            text(rule, "vers")
        ));
        if let Some(duplicate) = list(diff, "duplicates")
            .iter()
            .find(|d| d["draft"] == rule["id"])
        {
            lines.push(format!(
                "    same component and versions as existing rule {}",
                text(duplicate, "existing")
            ));
        }
    }
    let field_line = |change: &Value| {
        format!(
            "    {}: {} → {}",
            text(change, "field"),
            show(&change["before"]),
            show(&change["after"])
        )
    };
    for rule in list(diff, "changed") {
        lines.push(format!("~ {}", text(rule, "id")));
        lines.extend(list(rule, "dates").iter().map(field_line));
        let sources = &rule["sources"];
        for source in list(sources, "added") {
            lines.push(format!("    source added: {}", text(source, "url")));
        }
        for source in list(sources, "removed") {
            lines.push(format!("    source removed: {}", text(source, "url")));
        }
        for source in list(sources, "retitled") {
            lines.push(format!(
                "    source retitled: {}: {} → {}",
                text(source, "url"),
                text(source, "before"),
                text(source, "after")
            ));
        }
        lines.extend(list(rule, "fields").iter().map(field_line));
    }
    for rule in list(diff, "removed") {
        lines.push(format!("- {}", text(rule, "id")));
    }
    let context = &diff["supportContext"];
    for claim in list(context, "added") {
        lines.push(format!(
            "+ {}  (support context: {}, {} {})",
            text(claim, "id"),
            text(claim, "status"),
            text(claim, "purl"),
            text(claim, "vers")
        ));
    }
    for change in list(context, "changed") {
        lines.push(format!("~ {}  (support context)", text(change, "id")));
    }
    let left = match list(diff, "acknowledged").len() {
        0 => String::new(),
        count => format!(", {count} acknowledged"),
    };
    let claims = if context.is_object() {
        format!(
            "; {} support claim(s) added, {} changed",
            list(context, "added").len(),
            list(context, "changed").len()
        )
    } else {
        String::new()
    };
    lines.push(format!(
        "{} added, {} changed, {} removed, {} unchanged{left}{claims}",
        list(diff, "added").len(),
        list(diff, "changed").len(),
        list(diff, "removed").len(),
        list(diff, "unchanged").len()
    ));
    lines.join("\n") + "\n"
}

/// `diff <drafts.json> <registry.json> [--out FILE] [--fingerprints]`; exit code 10 on changes.
pub fn main(arguments: &[String]) -> Result<u8> {
    let mut files = Vec::new();
    let mut out = None;
    let mut fingerprints = false;
    let mut rest = arguments.iter();
    while let Some(argument) = rest.next() {
        match argument.as_str() {
            "--out" => {
                out = Some(
                    rest.next()
                        .ok_or_else(|| Error::new("--out needs a value."))?,
                )
            }
            "--fingerprints" => fingerprints = true,
            other if other.starts_with("--") => {
                return Err(Error(format!("Unknown option {other}.")));
            }
            _ => files.push(argument),
        }
    }
    let [drafts, registry] = files[..] else {
        return Err(Error::new(
            "Usage: diff <drafts.json> <registry.json> [--out FILE] [--fingerprints]",
        ));
    };
    let drafts: Value = serde_json::from_str(&std::fs::read_to_string(drafts)?)?;
    let registry: Value = serde_json::from_str(&std::fs::read_to_string(registry)?)?;
    validate_registry_v2(&registry).map_err(|e| Error(e.message))?;
    let diff = diff_drafts(
        &drafts,
        &registry,
        &load_acknowledged(Path::new(ACKNOWLEDGED_FILE))?,
    )?;
    if fingerprints {
        let reported: IndexSet<&str> = list(&diff, "added")
            .iter()
            .chain(list(&diff, "changed"))
            .map(|r| text(r, "id"))
            .collect();
        for rule in list(&drafts, "rules")
            .iter()
            .filter(|r| reported.contains(text(r, "id")))
        {
            println!(
                "\"{}:{}\": \"{}\"",
                text(&drafts, "importer"),
                text(rule, "id"),
                fingerprint(rule)
            );
        }
        return Ok(0);
    }
    if let Some(out) = out {
        output::write_file(Path::new(out), output::json_text(&diff)?)?;
    }
    print!("{}", render_diff_text(&diff));
    Ok(if has_changes(&diff) { 10 } else { 0 })
}
