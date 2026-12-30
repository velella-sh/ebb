//! Ported from `src/conformance/producer.ts`.

use std::sync::LazyLock;

use indexmap::IndexMap;
use regex::Regex;
use serde_json::Value;

use crate::errors::EbbError;
use crate::registry::{js_string, registry_v2_issues};
use crate::validate::issues::{error_pointer, pointer_segment};
use crate::validate::{js, schema};

const SCHEMA_BASE: &str = "https://velella.sh/ebb/schemas";
const REPOSITORY_BASE: &str = "https://github.com/velella-sh/ebb/schemas";

#[derive(Clone, Debug, PartialEq)]
pub struct ProducerIssue {
    pub id: String,
    pub pointer: String,
    pub message: String,
    pub text: String,
    /// Whether TypeScript writes `message` before `pointer`.
    pub message_first: bool,
}

fn rule_field_requirement(field: &str) -> &'static str {
    match field.split(['.', '[']).next().unwrap_or_default() {
        "sources" => "ELF-EVIDENCE-01",
        "provenance" => "ELF-EVIDENCE-02",
        "confidence" | "confidenceNote" => "ELF-EVIDENCE-04",
        "releaseDate" | "lts" => "ELF-RULE-06",
        "replacements" => "ELF-RULE-03",
        "migration" => "ELF-RULE-04",
        name if name.starts_with("x-") => "ELF-RULE-05",
        _ => "ELF-RULE-01",
    }
}

fn pattern(source: &str) -> Regex {
    Regex::new(source).expect("a pattern")
}

static RULE: LazyLock<Regex> = LazyLock::new(|| pattern(r#"^rule "([^"]+)": (.*)$"#));
static FIELD: LazyLock<Regex> = LazyLock::new(|| {
    pattern(r#"^(?:unknown field "([^"]+)"|([a-zA-Z][A-Za-z0-9_.\[\]-]*)(?-u:\b))"#)
});
static RULE_INDEX: LazyLock<Regex> = LazyLock::new(|| pattern(r"^/rules/([0-9]+)"));

pub fn producer_issues(document: &Value, as_of: &str) -> Result<Vec<ProducerIssue>, EbbError> {
    let id = format!("{SCHEMA_BASE}/lifecycle/document.schema.json");
    let errors = schema::validate(&id, document);
    if !errors.is_empty() {
        return Ok(errors
            .into_iter()
            .map(|error| {
                let index = RULE_INDEX
                    .captures(&error.instance_path)
                    .and_then(|found| found[1].parse::<usize>().ok());
                let rule = index
                    .and_then(|index| document["rules"].get(index))
                    .and_then(|rule| rule.get("id"))
                    .filter(|id| !id.is_null());
                let pointer = error_pointer(&error);
                let field = pointer.split('/').nth(3).unwrap_or_default();
                let id = match index {
                    None => "ELF-DIST-01",
                    Some(_) if field == "deadline" || field == "severity" => "ELF-EVENT-02",
                    Some(_) => rule_field_requirement(field),
                };
                let name = rule.map_or_else(|| "document".to_owned(), |id| js_string(Some(id)));
                let place = if error.instance_path.is_empty() {
                    "/"
                } else {
                    &error.instance_path
                };
                let missing = error.params["missingProperty"]
                    .as_str()
                    .filter(|name| !name.is_empty())
                    .map_or_else(String::new, |name| format!(" ({name})"));
                ProducerIssue {
                    id: id.to_owned(),
                    text: format!("{id} {name} {place}: {}{missing}", error.message),
                    message: error.message,
                    pointer,
                    message_first: true,
                }
            })
            .collect());
    }
    let mut registry = document.as_object().cloned().unwrap_or_default();
    registry.shift_remove("$schema");
    let registry = Value::Object(registry);
    let empty = Vec::new();
    let rules = registry["rules"].as_array().unwrap_or(&empty);
    let indices: IndexMap<&str, usize> = rules
        .iter()
        .enumerate()
        .filter_map(|(index, rule)| Some((rule["id"].as_str()?, index)))
        .collect();
    let mut issues: Vec<ProducerIssue> = registry_v2_issues(&registry)
        .into_iter()
        .map(|text| {
            let found = RULE.captures(&text);
            let index = found
                .as_ref()
                .and_then(|found| indices.get(&found[1]).copied());
            let message = found
                .as_ref()
                .and_then(|found| found.get(2))
                .map_or(text.as_str(), |found| found.as_str());
            let key = FIELD
                .captures(message)
                .and_then(|found| found.get(1).or_else(|| found.get(2)))
                .map(|found| found.as_str());
            let requirement = rule_field_requirement(key.unwrap_or_default());
            let id = if message.contains("deadline") {
                "ELF-EVENT-01"
            } else if requirement == "ELF-RULE-01" {
                "ELF-RULE-02"
            } else {
                requirement
            };
            let path: Vec<String> = key
                .unwrap_or_default()
                .split(['.', '[', ']'])
                .filter(|part| !part.is_empty())
                .map(pointer_segment)
                .collect();
            let path = format!("/{}", path.join("/"));
            ProducerIssue {
                id: id.to_owned(),
                message: message.to_owned(),
                pointer: index.map_or_else(|| path.clone(), |at| format!("/rules/{at}{path}")),
                text: format!("{id} {text}"),
                message_first: true,
            }
        })
        .collect();
    for (index, rule) in rules.iter().enumerate() {
        let id = js_string(rule.get("id"));
        let mut add = |requirement: &str, pointer: String, message: String| {
            issues.push(ProducerIssue {
                id: requirement.to_owned(),
                pointer,
                text: format!("{requirement} {id}: {message}"),
                message,
                message_first: false,
            });
        };
        for (at, source) in rule["sources"].as_array().into_iter().flatten().enumerate() {
            if js::url(&js_string(source.get("url"))).is_none() {
                add(
                    "ELF-EVIDENCE-01",
                    format!("/rules/{index}/sources/{at}/url"),
                    format!("sources[{at}].url must be a valid https URL"),
                );
            }
        }
        let event = rule["event"].as_str().unwrap_or_default();
        if rule["deadline"].as_str().is_some_and(|day| day > as_of)
            && matches!(event, "end-of-life" | "end-of-support" | "removed")
        {
            add(
                "ELF-EVENT-01",
                format!("/rules/{index}/deadline"),
                format!("future deadline cannot describe a completed {event} event"),
            );
        }
    }
    Ok(issues)
}

pub fn check_producer(document: &Value, as_of: &str) -> Result<Vec<String>, EbbError> {
    let format = document["schemaVersion"].as_str().unwrap_or_default();
    // Two schemas declare their id under the repository's URL.
    let (base, schema_id) = match format {
        "ebb.compat.v1" => (SCHEMA_BASE, "lifecycle/runtime-support.schema"),
        "ebb.image-variants.v1" => (SCHEMA_BASE, "lifecycle/image-variants.schema"),
        "ebb.evidence-resolution.v1" => (SCHEMA_BASE, "evidence-resolution.v1.schema"),
        "ebb.support-context.v1" => (SCHEMA_BASE, "support-context.v1.schema"),
        "ebb.lifecycle-consequences.v1" => (REPOSITORY_BASE, "lifecycle-consequences.v1.schema"),
        "ebb.python-compatibility.v1" => (SCHEMA_BASE, "python-compatibility.v1.schema"),
        "ebb.javascript-compatibility.v1" => (SCHEMA_BASE, "javascript-compatibility.v1.schema"),
        "ebb.database-driver-compatibility.v1" => {
            (SCHEMA_BASE, "database-driver-compatibility.v1.schema")
        }
        "ebb.kubernetes-compatibility.v1" => (SCHEMA_BASE, "kubernetes-compatibility.v1.schema"),
        "ebb.gpu-compatibility.v1" => (SCHEMA_BASE, "gpu-compatibility.v1.schema"),
        "ebb.decision-diff.v1" => (REPOSITORY_BASE, "decision-diff.v1.schema"),
        _ => {
            return Ok(producer_issues(document, as_of)?
                .into_iter()
                .map(|issue| issue.text)
                .collect());
        }
    };
    let requirement = match format {
        "ebb.compat.v1" => "ELF-COMPONENT-02",
        "ebb.image-variants.v1" => "ELF-COMPONENT-04",
        _ => "ELF-COMPONENT-01",
    };
    Ok(
        schema::validate(&format!("{base}/{schema_id}.json"), document)
            .iter()
            .map(|error| {
                let pointer = error_pointer(error);
                let pointer = if pointer.is_empty() { "/" } else { &pointer };
                format!("{requirement} {pointer}: {}", error.message)
            })
            .collect(),
    )
}
