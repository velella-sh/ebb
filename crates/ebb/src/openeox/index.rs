//! Ported from `src/openeox/index.ts`.

use serde_json::{Value, json};

use crate::lifecycle_docs::{
    DraftFields, LifecycleError, ReadOptions, component_identity, document_error, draft_rule,
    finish_read, is_utc_timestamp, parse_json_input, pointer_of, reader_options,
};

const CORE_SCHEMA: &str = "https://docs.oasis-open.org/openeox/eox-core/v1.0/schema/core.json";

struct Parsed<'a> {
    index: usize,
    vers: &'a str,
    life: Option<String>,
    security: Option<String>,
    updated: String,
}

fn issue(pointer: impl AsRef<str>, message: impl AsRef<str>) -> Value {
    json!({ "pointer": pointer.as_ref(), "message": message.as_ref() })
}

fn day(value: &Value) -> String {
    value
        .as_str()
        .unwrap_or_default()
        .chars()
        .take(10)
        .collect()
}

fn date_field(core: &Value, key: &str, at: &str, issues: &mut Vec<Value>) -> Option<String> {
    let at = format!("{at}/{key}");
    let Some(value) = core.get(key) else {
        let message = format!("required property \"{key}\" is missing");
        issues.push(issue(at, message));
        return None;
    };
    if value == "tba" || value.is_boolean() {
        return None;
    }
    if !is_utc_timestamp(value) {
        issues.push(issue(
            at,
            "must be a UTC timestamp ending in Z, \"tba\" or a boolean",
        ));
        return None;
    }
    Some(day(value))
}

fn read_record<'a>(
    record: &'a Value,
    index: usize,
    issues: &mut Vec<Value>,
    parsed: &mut Vec<Parsed<'a>>,
) {
    let at = format!("/records/{index}");
    let Some(fields) = record.as_object() else {
        issues.push(issue(at, "each record must be an object"));
        return;
    };
    for key in fields.keys() {
        if !["vers", "core"].contains(&key.as_str()) {
            let message = format!("unknown property \"{key}\"");
            issues.push(issue(format!("{at}/{key}"), message));
        }
    }
    let vers = record["vers"].as_str();
    if vers.is_none() {
        issues.push(issue(format!("{at}/vers"), "must be a VERS range string"));
    }
    let core = &record["core"];
    let Some(core_fields) = core.as_object() else {
        issues.push(issue(format!("{at}/core"), "must be an object"));
        return;
    };
    let known = [
        "$schema",
        "end_of_life",
        "end_of_security_support",
        "last_updated",
    ];
    for key in core_fields.keys() {
        if !known.contains(&key.as_str()) {
            let message = format!("unknown property \"{key}\"");
            issues.push(issue(format!("{at}/core/{key}"), message));
        }
    }
    if core["$schema"] != CORE_SCHEMA {
        let message = format!("must be {CORE_SCHEMA}");
        issues.push(issue(format!("{at}/core/$schema"), message));
    }
    let core_at = format!("{at}/core");
    let life = date_field(core, "end_of_life", &core_at, issues);
    let security = date_field(core, "end_of_security_support", &core_at, issues);
    if let (Some(life), Some(security)) = (&life, &security)
        && security > life
    {
        issues.push(issue(
            format!("{at}/core/end_of_security_support"),
            "must not be later than end_of_life",
        ));
    }
    let mut updated = String::new();
    if is_utc_timestamp(&core["last_updated"]) {
        updated = day(&core["last_updated"]);
    } else {
        issues.push(issue(
            format!("{at}/core/last_updated"),
            "must be a UTC timestamp ending in Z",
        ));
    }
    if let Some(vers) = vers.filter(|_| !updated.is_empty()) {
        parsed.push(Parsed {
            index,
            vers,
            life,
            security,
            updated,
        });
    }
}

/// Read an Ebb OpenEoX envelope into lifecycle rules:
/// `{ format, identifiers, updatedAt, asOf, rules, skipped }`.
pub fn read_open_eox(input: &Value, options: &ReadOptions<'_>) -> Result<Value, LifecycleError> {
    let (source, as_of) = reader_options(options)?;
    let doc = parse_json_input(input, "OpenEoX")?;
    let mut issues = Vec::new();
    let Some(fields) = doc.as_object() else {
        let found = issue("", "the document must be a JSON object");
        return Err(document_error("OpenEoX", vec![found]));
    };
    for key in fields.keys() {
        if !["experimental", "specification", "identifier", "records"].contains(&key.as_str()) {
            let message = format!("unknown property \"{key}\"");
            issues.push(issue(pointer_of(&[key]), message));
        }
    }
    if fields.get("experimental").is_some_and(|v| !v.is_boolean()) {
        issues.push(issue("/experimental", "must be a boolean"));
    }
    if fields
        .get("specification")
        .is_some_and(|v| !v["version"].is_string())
    {
        issues.push(issue(
            "/specification",
            "must be an object with a string \"version\"",
        ));
    }
    let identity = doc["identifier"].as_str().and_then(component_identity);
    if identity.is_none() {
        issues.push(issue("/identifier", "must be a valid Package URL"));
    }
    let records = doc["records"].as_array();
    if records.is_none_or(Vec::is_empty) {
        issues.push(issue("/records", "must be a non-empty array"));
    }

    let mut parsed = Vec::new();
    for (index, record) in records.into_iter().flatten().enumerate() {
        read_record(record, index, &mut issues, &mut parsed);
    }
    if !issues.is_empty() {
        return Err(document_error("OpenEoX", issues));
    }

    let purl = identity.unwrap_or_default();
    let mut rules = Vec::new();
    let mut skipped = Vec::new();
    for record in &parsed {
        let at = format!("/records/{}/core", record.index);
        let statements = [
            ("end_of_life", &record.life, "vendorSupportEnd"),
            (
                "end_of_security_support",
                &record.security,
                "securitySupportEnd",
            ),
        ];
        for (field, date, flag) in statements {
            let pointer = format!("{at}/{field}");
            let Some(date) = date else {
                let reason = format!("{field} carries no date");
                skipped.push(json!({ "pointer": pointer, "reason": reason }));
                continue;
            };
            let event = if field == "end_of_life" {
                if *date > as_of {
                    "scheduled-end-of-life"
                } else {
                    "end-of-life"
                }
            } else if *date > as_of {
                let reason =
                    format!("end_of_security_support takes effect on {date}, after {as_of}");
                skipped.push(json!({ "pointer": pointer, "reason": reason }));
                continue;
            } else {
                "end-of-support"
            };
            let (rule, problems) = draft_rule(DraftFields {
                format: "openeox",
                purl: &purl,
                vers: record.vers,
                event,
                deadline: date,
                key: field,
                label: &format!("{field} on {date}"),
                summary: &format!("The publisher's OpenEoX record reports {field} on {date}."),
                sources: vec![json!({
                    "title": "OpenEoX document",
                    "url": source,
                    "pointer": pointer,
                    "accessedAt": record.updated,
                })],
                observed_at: &record.updated,
                extension: Some(json!({ flag: true })),
            })?;
            if problems.is_empty() {
                rules.push(rule);
            }
            for message in problems {
                let at = format!("/records/{}/vers", record.index);
                issues.push(issue(at, message));
            }
        }
    }
    if !issues.is_empty() {
        return Err(document_error("OpenEoX", issues));
    }
    let updated_at = parsed
        .iter()
        .map(|record| record.updated.as_str())
        .max()
        .unwrap_or_default();
    Ok(finish_read(
        "openeox",
        &[purl],
        updated_at,
        &as_of,
        rules,
        skipped,
    ))
}
