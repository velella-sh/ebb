//! Ported from `src/cle/index.ts`.

use std::sync::LazyLock;

use indexmap::{IndexMap, IndexSet};
use regex::Regex;
use serde_json::{Map, Value, json};

use crate::export::cle::CLE_SCHEMA;
use crate::lifecycle_docs::{
    DraftFields, LifecycleError, ReadOptions, component_identity, document_error, draft_rule,
    finish_read, is_utc_timestamp, parse_json_input, pointer_of, reader_options,
};
use crate::validate::js;

const OTHER_SCHEMA: &str = "https://ecma-tc54.github.io/ECMA-428/cle.v1.0.0.schema.json";

/// Required and allowed properties per event type, from the CLE 1.0.0 schema.
const SHAPES: [(&str, &[&str], &[&str]); 9] = [
    ("released", &["version"], &["version", "license"]),
    (
        "endOfDevelopment",
        &["versions", "supportId"],
        &["versions", "supportId"],
    ),
    (
        "endOfSupport",
        &["versions", "supportId"],
        &["versions", "supportId"],
    ),
    ("endOfLife", &["versions"], &["versions"]),
    ("endOfDistribution", &["versions"], &["versions"]),
    ("endOfMarketing", &["versions"], &["versions"]),
    (
        "supersededBy",
        &["supersededByVersion"],
        &["supersededByVersion", "versions"],
    ),
    (
        "componentRenamed",
        &["identifiers"],
        &["identifiers", "description", "references"],
    ),
    (
        "withdrawn",
        &["eventId"],
        &["eventId", "references", "reason"],
    ),
];
const BASE: [&str; 4] = ["id", "type", "effective", "published"];

#[derive(Default)]
struct Problems(Vec<Value>);

impl Problems {
    fn add(&mut self, pointer: impl AsRef<str>, message: impl AsRef<str>) {
        self.0
            .push(json!({ "pointer": pointer.as_ref(), "message": message.as_ref() }));
    }
}

fn object_keys(value: &Map<String, Value>, allowed: &[&str], base: &str, problems: &mut Problems) {
    for key in value.keys() {
        if !allowed.contains(&key.as_str()) {
            // TypeScript passes the whole base pointer as one segment, so its slashes are escaped.
            let pointer = if base.is_empty() {
                pointer_of(&[key])
            } else {
                pointer_of(&[base, key])
            };
            let pointer = match pointer.strip_prefix("//") {
                Some(rest) => format!("/{rest}"),
                None => pointer,
            };
            problems.add(pointer, format!("unknown property \"{key}\""));
        }
    }
}

fn is_url(value: &Value) -> bool {
    value.as_str().is_some_and(|text| js::url(text).is_some())
}

/// `new Set(items).size !== items.length`: objects and arrays are distinct by reference.
fn repeats(items: &[Value]) -> bool {
    let mut seen: Vec<&Value> = Vec::new();
    items.iter().any(|item| {
        if item.is_object() || item.is_array() {
            return false;
        }
        let found = seen.contains(&item);
        seen.push(item);
        found
    })
}

fn check_urls(value: &Value, pointer: &str, problems: &mut Problems, what: &str) {
    let Some(items) = value.as_array().filter(|items| !items.is_empty()) else {
        problems.add(pointer, format!("{what} must be a non-empty array"));
        return;
    };
    for (index, item) in items.iter().enumerate() {
        if !is_url(item) {
            let at = format!("{pointer}/{index}");
            problems.add(at, format!("{what} must hold URLs"));
        }
    }
    if repeats(items) {
        problems.add(pointer, format!("{what} must not repeat a value"));
    }
}

struct Parsed<'a> {
    index: usize,
    id: f64,
    kind: &'a str,
    effective: &'a str,
    record: &'a Value,
}

fn is_integer(value: &Value) -> bool {
    value.as_f64().is_some_and(|n| n.fract() == 0.0)
}

/// `raw[key]` of a key the object has, `undefined` otherwise.
type Support<'a> = IndexMap<&'a str, Option<&'a str>>;

fn validate_document<'a>(
    doc: &'a Value,
    problems: &mut Problems,
) -> (Vec<Parsed<'a>>, Support<'a>) {
    let mut events = Vec::new();
    let mut support = Support::new();
    let Some(fields) = doc.as_object() else {
        problems.add("", "the document must be a JSON object");
        return (events, support);
    };
    let top = [
        "$schema",
        "identifier",
        "updatedAt",
        "events",
        "definitions",
        "index",
        "next",
    ];
    for key in fields.keys() {
        if !top.contains(&key.as_str()) {
            problems.add(pointer_of(&[key]), format!("unknown property \"{key}\""));
        }
    }
    for key in ["$schema", "identifier", "updatedAt", "events"] {
        if !fields.contains_key(key) {
            let message = format!("required property \"{key}\" is missing");
            problems.add(pointer_of(&[key]), message);
        }
    }
    if let Some(schema) = fields.get("$schema")
        && !schema
            .as_str()
            .is_some_and(|id| id == CLE_SCHEMA || id == OTHER_SCHEMA)
    {
        let message = format!("must be the CLE 1.0.0 schema URL {CLE_SCHEMA}");
        problems.add("/$schema", message);
    }
    if let Some(updated) = fields.get("updatedAt")
        && !is_utc_timestamp(updated)
    {
        problems.add("/updatedAt", "must be a UTC timestamp ending in Z");
    }
    for key in ["index", "next"] {
        if let Some(value) = fields.get(key)
            && !is_url(value)
        {
            problems.add(pointer_of(&[key]), "must be a URL");
        }
    }
    if let Some(identifier) = fields.get("identifier") {
        let ids: Vec<&Value> = match identifier {
            Value::Array(items) => items.iter().collect(),
            other => vec![other],
        };
        if ids.is_empty() || ids.iter().any(|id| !id.is_string()) {
            problems.add(
                "/identifier",
                "must be a Package URL string or a non-empty array of them",
            );
        } else {
            let ids: Vec<&str> = ids.iter().filter_map(|id| id.as_str()).collect();
            for (index, id) in ids.iter().enumerate() {
                if component_identity(id).is_none() {
                    let at = if identifier.is_string() {
                        "/identifier".to_owned()
                    } else {
                        format!("/identifier/{index}")
                    };
                    problems.add(at, format!("\"{id}\" is not a valid Package URL"));
                }
            }
            if ids.iter().collect::<IndexSet<_>>().len() != ids.len() {
                problems.add("/identifier", "must not repeat an identifier");
            }
        }
    }
    if let Some(definitions) = fields.get("definitions") {
        if let Some(definitions) = definitions.as_object() {
            object_keys(definitions, &["support"], "/definitions", problems);
            if let Some(list) = definitions.get("support") {
                match list.as_array().filter(|list| !list.is_empty()) {
                    None => problems.add("/definitions/support", "must be a non-empty array"),
                    Some(list) => {
                        for (index, item) in list.iter().enumerate() {
                            read_policy(item, index, problems, &mut support);
                        }
                    }
                }
            }
        } else {
            problems.add("/definitions", "must be an object");
        }
    }
    let list = fields.get("events").and_then(Value::as_array);
    let Some(list) = list.filter(|list| !list.is_empty()) else {
        if fields.contains_key("events") {
            problems.add("/events", "must be a non-empty array");
        }
        return (events, support);
    };
    let mut previous = f64::INFINITY;
    for (index, raw) in list.iter().enumerate() {
        read_event(raw, index, problems, &support, &mut previous, &mut events);
    }
    (events, support)
}

fn read_policy<'a>(
    item: &'a Value,
    index: usize,
    problems: &mut Problems,
    support: &mut Support<'a>,
) {
    let at = format!("/definitions/support/{index}");
    let (Some(fields), Some(id), Some(_)) = (
        item.as_object(),
        item["id"].as_str(),
        item["description"].as_str(),
    ) else {
        problems.add(
            at,
            "each support policy needs a string \"id\" and \"description\"",
        );
        return;
    };
    object_keys(fields, &["id", "description", "url"], &at, problems);
    if fields.get("url").is_some_and(|url| !is_url(url)) {
        problems.add(format!("{at}/url"), "must be a URL");
    }
    if support.contains_key(id) {
        let message = format!("support policy \"{id}\" is defined twice");
        problems.add(format!("{at}/id"), message);
    }
    support.insert(id, item["url"].as_str());
}

static RANGE: &str = "must be an object with a string \"range\"";

fn read_event<'a>(
    raw: &'a Value,
    index: usize,
    problems: &mut Problems,
    support: &Support<'a>,
    previous: &mut f64,
    events: &mut Vec<Parsed<'a>>,
) {
    let at = format!("/events/{index}");
    let Some(fields) = raw.as_object() else {
        problems.add(at, "each event must be an object");
        return;
    };
    let kind = fields.get("type").and_then(Value::as_str);
    let shape = SHAPES.iter().find(|(name, ..)| Some(*name) == kind);
    let Some(&(kind, required, allowed)) = shape else {
        let names: Vec<&str> = SHAPES.iter().map(|(name, ..)| *name).collect();
        problems.add(
            format!("{at}/type"),
            format!("must be one of {}", names.join(", ")),
        );
        return;
    };
    for key in BASE.iter().chain(required) {
        if !fields.contains_key(*key) {
            let message = format!("required property \"{key}\" is missing for {kind}");
            problems.add(format!("{at}/{key}"), message);
        }
    }
    for key in fields.keys() {
        if !BASE.contains(&key.as_str()) && !allowed.contains(&key.as_str()) {
            let message = format!("property \"{key}\" is not allowed on {kind}");
            problems.add(format!("{at}/{key}"), message);
        }
    }
    let id = fields.get("id");
    let number = id.and_then(Value::as_f64);
    if id.is_some_and(|id| !is_integer(id)) || number.is_some_and(|n| n < 1.0) {
        problems.add(format!("{at}/id"), "must be an integer of at least 1");
    } else if let Some(number) = number {
        if number >= *previous {
            problems.add(
                format!("{at}/id"),
                "events must be ordered by id, highest first, without repeats",
            );
        }
        *previous = number;
    }
    for key in ["effective", "published"] {
        if fields.get(key).is_some_and(|v| !is_utc_timestamp(v)) {
            problems.add(format!("{at}/{key}"), "must be a UTC timestamp ending in Z");
        }
    }
    if let Some(versions) = fields.get("versions") {
        match versions.as_array().filter(|list| !list.is_empty()) {
            None => problems.add(format!("{at}/versions"), "must be a non-empty array"),
            Some(list) => {
                for (i, item) in list.iter().enumerate() {
                    let place = format!("{at}/versions/{i}");
                    match item.as_object().filter(|_| item["range"].is_string()) {
                        Some(item) => object_keys(item, &["range"], &place, problems),
                        None => problems.add(place, RANGE),
                    }
                }
                let texts: IndexSet<String> =
                    list.iter().map(|item| js::stringify(item, 0)).collect();
                if texts.len() != list.len() {
                    problems.add(format!("{at}/versions"), "must not repeat a range");
                }
            }
        }
    }
    for key in [
        "supportId",
        "supersededByVersion",
        "version",
        "license",
        "description",
        "reason",
    ] {
        if fields.get(key).is_some_and(|v| !v.is_string()) {
            problems.add(format!("{at}/{key}"), "must be a string");
        }
    }
    if let Some(event_id) = fields.get("eventId") {
        let value = event_id.as_f64();
        if !is_integer(event_id) || value.is_some_and(|n| n < 1.0) {
            problems.add(format!("{at}/eventId"), "must be an integer of at least 1");
        } else if number.zip(value).is_some_and(|(id, value)| value >= id) {
            problems.add(format!("{at}/eventId"), "must name an earlier event");
        }
    }
    if let Some(references) = fields.get("references") {
        check_urls(
            references,
            &format!("{at}/references"),
            problems,
            "references",
        );
    }
    if let Some(identifiers) = fields.get("identifiers")
        && !identifiers.as_array().is_some_and(|list| {
            !list.is_empty()
                && list
                    .iter()
                    .all(|item| item["type"].is_string() && item["value"].is_string())
        })
    {
        problems.add(
            format!("{at}/identifiers"),
            "must be a non-empty array of objects with string \"type\" and \"value\"",
        );
    }
    if kind == "endOfSupport"
        && let Some(support_id) = fields.get("supportId").and_then(Value::as_str)
        && !support.contains_key(support_id)
    {
        let message = format!("\"{support_id}\" is not defined in definitions.support");
        problems.add(format!("{at}/supportId"), message);
    }
    if let (Some(id), Some(effective)) = (number, fields.get("effective").and_then(Value::as_str)) {
        events.push(Parsed {
            index,
            id,
            kind,
            effective,
            record: raw,
        });
    }
}

static EXTENDED: LazyLock<Regex> =
    LazyLock::new(|| Regex::new("^ebb-(active|extended)(?:-policy-[0-9]+)?$").expect("a pattern"));

fn support_event(support_id: &str) -> &'static str {
    match EXTENDED.captures(support_id) {
        Some(found) if &found[1] == "active" => "end-of-active-support",
        Some(_) => "end-of-extended-support",
        None => "end-of-support",
    }
}

fn day(text: &str) -> String {
    text.chars().take(10).collect()
}

/// Read one page of a CLE 1.0.0 document into lifecycle rules:
/// `{ format, identifiers, updatedAt, asOf, rules, skipped, next?, index? }`.
pub fn read_cle(input: &Value, options: &ReadOptions<'_>) -> Result<Value, LifecycleError> {
    let (source, as_of) = reader_options(options)?;
    let doc = parse_json_input(input, "CLE")?;
    let mut problems = Problems::default();
    let (events, support) = validate_document(&doc, &mut problems);
    if !problems.0.is_empty() {
        return Err(document_error("CLE", problems.0));
    }

    let ids: Vec<&Value> = match &doc["identifier"] {
        Value::Array(items) => items.iter().collect(),
        other => vec![other],
    };
    let identifiers: IndexSet<String> = ids
        .iter()
        .filter_map(|id| component_identity(id.as_str()?))
        .collect();
    let identifiers: Vec<String> = identifiers.into_iter().collect();
    let updated_at = day(doc["updatedAt"].as_str().unwrap_or_default());

    let mut withdrawn: Vec<f64> = Vec::new();
    for event in &events {
        if event.kind == "withdrawn"
            && !withdrawn.contains(&event.id)
            && let Some(target) = event.record["eventId"].as_f64()
        {
            withdrawn.push(target);
        }
    }

    let mut rules = Vec::new();
    let mut skipped = Vec::new();
    for event in &events {
        let at = format!("/events/{}", event.index);
        let mut skip = |reason: String| skipped.push(json!({ "pointer": at, "reason": reason }));
        if withdrawn.contains(&event.id) {
            skip("withdrawn by the publisher".to_owned());
            continue;
        }
        let deadline = day(event.effective);
        let future = deadline > as_of;
        let mut kind = None;
        let mut support_id = None;
        if event.kind == "endOfLife" {
            kind = Some(if future {
                "scheduled-end-of-life"
            } else {
                "end-of-life"
            });
        } else if event.kind == "endOfSupport" {
            let id = event.record["supportId"].as_str().unwrap_or_default();
            support_id = Some(id);
            let found = support_event(id);
            kind = Some(found);
            if found == "end-of-support" && future {
                skip(format!(
                    "endOfSupport takes effect on {deadline}, after {as_of}"
                ));
                continue;
            }
        }
        let (Some(kind), Some(ranges)) = (kind, event.record["versions"].as_array()) else {
            skip(format!("{} has no lifecycle rule in Ebb", event.kind));
            continue;
        };
        let policy_url = support_id.and_then(|id| support.get(id).copied().flatten());
        for identifier in &identifiers {
            for (range_index, range) in ranges.iter().enumerate() {
                let mut sources = vec![json!({
                    "title": "CLE document",
                    "url": source,
                    "pointer": format!("{at}/effective"),
                    "accessedAt": updated_at,
                })];
                if let Some(url) = policy_url.filter(|url| url.starts_with("https://")) {
                    let title = format!("Support policy {}", support_id.unwrap_or_default());
                    sources.push(json!({ "title": title, "url": url, "accessedAt": updated_at }));
                }
                let suffix = support_id
                    .filter(|id| !id.is_empty())
                    .map_or_else(String::new, |id| format!(" for {id}"));
                let (rule, found) = draft_rule(DraftFields {
                    format: "cle",
                    purl: identifier,
                    vers: range["range"].as_str().unwrap_or_default(),
                    event: kind,
                    deadline: &deadline,
                    key: &crate::registry::js_string(event.record.get("id")),
                    label: &format!("{} on {deadline}", event.kind),
                    summary: &format!(
                        "The publisher's CLE document reports {}{suffix} on {deadline}.",
                        event.kind
                    ),
                    sources,
                    observed_at: &updated_at,
                    extension: (event.kind == "endOfLife").then(|| json!({ "terminal": true })),
                })?;
                if found.is_empty() {
                    rules.push(rule);
                }
                for message in found {
                    problems.add(format!("{at}/versions/{range_index}/range"), message);
                }
            }
        }
    }
    if !problems.0.is_empty() {
        return Err(document_error("CLE", problems.0));
    }
    let mut read = finish_read("cle", &identifiers, &updated_at, &as_of, rules, skipped);
    for key in ["next", "index"] {
        if doc[key].is_string() {
            read[key] = doc[key].clone();
        }
    }
    Ok(read)
}
