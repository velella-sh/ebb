//! Ported from `tools/rules/lifecycle-declaration.ts`.

use crate::js::{self, re};
use crate::recording::sha256;
use crate::{Error, Result};
use chrono::{DateTime, SecondsFormat};
use indexmap::IndexSet;
use serde_json::{Map, Value, json};
use velella_ebb::registry::is_iso_date;
use velella_ebb::validate::declaration::{
    DeclarationError, declaration_issue, declaration_reference, declaration_structure,
    expand_declaration, https, manifest_component,
};
use velella_ebb::validate::semantic::declaration_semantics;

pub use velella_ebb::validate::declaration::DECLARATION_SCHEMA_ID;

/// Declaration keys with the event and support program each one names.
pub const MILESTONES: [(&str, &str, Option<&str>); 4] = [
    (
        "endOfActiveSupport",
        "end-of-active-support",
        Some("active"),
    ),
    ("endOfSupport", "end-of-support", Some("standard")),
    (
        "endOfExtendedSupport",
        "end-of-extended-support",
        Some("extended"),
    ),
    ("endOfLife", "end-of-life", None),
];

fn text<'a>(value: &'a Value, key: &str) -> &'a str {
    value[key].as_str().unwrap_or_default()
}

/// Projects one declared milestone; `value` is a day or `{ date, planned }`.
pub fn declaration_rule(
    component: &str,
    versions: &str,
    key: &str,
    value: &Value,
    evidence: &Value,
) -> Option<Value> {
    let planned = !value.is_string();
    let deadline = value.as_str().unwrap_or_else(|| text(value, "date"));
    let (_, declared, _) = MILESTONES.iter().find(|(name, ..)| *name == key)?;
    let future = deadline > text(evidence, "reviewedAt");
    if *declared == "end-of-support" && future {
        return None;
    }
    let event = if *declared == "end-of-life" && future {
        "scheduled-end-of-life"
    } else {
        declared
    };
    let hashed = sha256(json!([component, versions, key]).to_string().as_bytes());
    let mut rule = json!({
        "id": format!("declaration.{}", &hashed[..20]),
        "ecosystem": evidence["ecosystem"],
        "purl": component,
        "vers": versions,
        "event": event,
        "deadline": deadline,
        "title": format!("{component} {event}"),
        "summary": format!("Maintainer declaration gives {deadline} as {event} for {versions}."),
        "severity": "low",
        "confidence": if planned { "likely" } else { "confirmed" },
    });
    if planned {
        rule["confidenceNote"] = json!("The maintainer marked this date as planned.");
    }
    rule["sources"] = json!([{
        "title": "Maintainer lifecycle declaration",
        "url": evidence["url"],
        "accessedAt": evidence["observedAt"],
    }]);
    Some(rule)
}

enum Failure {
    Invalid(String),
    Other(Error),
}

impl From<DeclarationError> for Failure {
    fn from(error: DeclarationError) -> Self {
        match error {
            DeclarationError::Issue(issue) => Self::Invalid(issue.id),
            DeclarationError::Other(error) => Self::Other(Error(error.message)),
        }
    }
}

fn reject<T>(requirement: &str) -> std::result::Result<T, Failure> {
    Err(Failure::Invalid(declaration_issue(requirement, "", "").id))
}

fn read_standalone(input: &Value) -> std::result::Result<Value, Failure> {
    let shape = declaration_structure(input);
    let named = |suffix: &str| shape.iter().find(|issue| issue.id.ends_with(suffix));
    let issue = named("-03")
        .or_else(|| named("-06"))
        .or_else(|| named("-02"))
        .or_else(|| shape.first())
        .cloned();
    let issue = match issue {
        Some(issue) => Some(issue),
        None => declaration_semantics(input)
            .map_err(|e| Failure::Other(Error(e.message)))?
            .into_iter()
            .next(),
    };
    match issue {
        Some(issue) => Err(Failure::Invalid(issue.id)),
        None => Ok(input.clone()),
    }
}

fn read_manifest(input: &Value) -> std::result::Result<Option<Value>, Failure> {
    let manifest = &input["document"];
    let npm = input["format"] == "npm";
    let value = if npm {
        manifest.get("lifecycle")
    } else {
        manifest["tool"].get("lifecycle")
    };
    let Some(value) = value else {
        return Ok(None);
    };
    let name = if npm {
        manifest.get("name")
    } else {
        manifest["project"].get("name")
    };
    let component = manifest_component(if npm { "npm" } else { "pypi" }, name)?;
    if npm && let Some(reference) = value.as_str() {
        let path = declaration_reference(reference)?;
        let Some(file) = input["files"].get(&path) else {
            return reject("05");
        };
        let document = read_standalone(file)?;
        if document["component"] != component.as_str() {
            return reject("04");
        }
        return Ok(Some(document));
    }
    let pointer = if npm { "/lifecycle" } else { "/tool/lifecycle" };
    read_standalone(&expand_declaration(&component, value, pointer)?).map(Some)
}

fn answer(input: &Value) -> std::result::Result<Value, Failure> {
    let root = input.get("root").map(read_standalone).transpose()?;
    let manifest = if input["format"] == "standalone" {
        Some(read_standalone(&input["document"])?)
    } else {
        read_manifest(input)?
    };
    if let (Some(root), Some(manifest)) = (&root, &manifest)
        && root != manifest
    {
        return reject("05");
    }
    let Some(document) = root.or(manifest) else {
        return Ok(json!({ "status": "absent" }));
    };
    if document.get("cle").is_some_and(|c| !c.is_null() && c != "") {
        return Ok(json!({ "status": "valid", "rules": [], "cle": document["cle"] }));
    }
    let Some(evidence) = input.get("evidence").filter(|e| !e.is_null()) else {
        return Ok(json!({ "status": "valid" }));
    };
    let url = https(text(evidence, "url"));
    let pinned = url.is_some_and(|url| {
        url.path
            .split('/')
            .any(|part| js::test(re!(r"^(?:[a-f\d]{40}|[a-f\d]{64})$", "i"), part))
    });
    if !pinned
        || !is_iso_date(&evidence["observedAt"])
        || !is_iso_date(&evidence["reviewedAt"])
        || text(evidence, "observedAt") > text(evidence, "reviewedAt")
        || js::trim(text(evidence, "reviewer")).is_empty()
    {
        return reject("07");
    }
    let published = text(evidence, "published");
    let exact = js::test(re!(r"^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$"), published)
        && DateTime::parse_from_rfc3339(published).is_ok_and(|moment| {
            moment.to_utc().to_rfc3339_opts(SecondsFormat::Secs, true) == published
        });
    if !exact {
        return reject("08");
    }
    let mut rules = Vec::new();
    let mut events: Vec<Value> = Vec::new();
    let mut programs = IndexSet::new();
    let mut cle_event = |kind: &str, day: &str, fields: Map<String, Value>| {
        let mut event = json!({
            "id": events.len() + 1,
            "type": kind,
            "effective": format!("{day}T00:00:00Z"),
            "published": published,
        });
        for (key, value) in fields {
            event[key] = value;
        }
        events.push(event);
    };
    let component = text(&document, "component");
    for line in document["lines"].as_array().into_iter().flatten() {
        let versions = text(line, "versions");
        if let Some(released) = line.get("released") {
            if text(released, "date") > text(evidence, "observedAt") {
                return reject("03");
            }
            let mut fields = Map::new();
            fields.insert("version".to_owned(), released["version"].clone());
            cle_event("released", text(released, "date"), fields);
        }
        for (key, _, program) in MILESTONES {
            let Some(value) = line.get(key) else {
                continue;
            };
            let deadline = value.as_str().unwrap_or_else(|| text(value, "date"));
            programs.extend(program);
            let mut fields = Map::new();
            fields.insert("versions".to_owned(), json!([{ "range": versions }]));
            if let Some(program) = program {
                fields.insert("supportId".to_owned(), json!(program));
            }
            let kind = if program.is_some() {
                "endOfSupport"
            } else {
                "endOfLife"
            };
            cle_event(kind, deadline, fields);
            let Some(mut rule) = declaration_rule(component, versions, key, value, evidence) else {
                continue;
            };
            let conflicts = input["vendorRules"]
                .as_array()
                .into_iter()
                .flatten()
                .any(|vendor| {
                    vendor["purl"] == component
                        && vendor["vers"] == versions
                        && (vendor["event"] == rule["event"]
                            || (key == "endOfLife" && vendor["event"] == "end-of-life"))
                        && vendor["deadline"] != deadline
                });
            if conflicts {
                return reject("07");
            }
            rule["provenance"] = json!({
                "observedAt": evidence["observedAt"],
                "reviewedAt": evidence["reviewedAt"],
                "reviewer": evidence["reviewer"],
                "method": "upstream",
            });
            rules.push(rule);
        }
    }
    events.reverse();
    let mut cle = json!({
        "$schema": "https://tc54.org/schemas/cle/cle-1.0.0.schema.json",
        "identifier": component,
        "updatedAt": published,
        "events": events,
    });
    if !programs.is_empty() {
        let support: Vec<Value> = programs
            .iter()
            .map(|id| {
                let mut entry = json!({ "id": id, "description": format!("{id} support") });
                if !text(&document, "policy").is_empty() {
                    entry["url"] = document["policy"].clone();
                }
                entry
            })
            .collect();
        cle["definitions"] = json!({ "support": support });
    }
    Ok(json!({ "status": "valid", "rules": rules, "cle": cle }))
}

/// The answer for one declaration request: absent, invalid, or its rules and CLE document.
pub fn declaration_answer(input: &Value) -> Result<Value> {
    match answer(input) {
        Ok(value) => Ok(value),
        Err(Failure::Invalid(error)) => Ok(json!({ "status": "invalid", "error": error })),
        Err(Failure::Other(error)) => Err(error),
    }
}
