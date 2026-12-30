//! Ported from `src/lifecycle-docs.ts`.

use std::sync::LazyLock;

use regex::Regex;
use serde_json::{Map, Value, json};

use crate::create::{EbbInstance, EcosystemInput, create_ebb};
use crate::errors::{EbbError, EbbErrorCode};
use crate::purl::{identity_of, parse_purl};
use crate::registry::{is_iso_date, registry_v2_issues};
use crate::types::registry::REGISTRY_V2_SCHEMA_VERSION;
use crate::upcoming::today;
use crate::validate::issues::pointer_segment;
use crate::validate::js;

/// An error of the CLE and OpenEoX readers. A `LifecycleDocumentError` has `issues`, each
/// `{ pointer, message }`; no rules are produced.
#[derive(Debug)]
pub struct LifecycleError {
    pub error: EbbError,
    pub issues: Vec<Value>,
}

impl From<EbbError> for LifecycleError {
    fn from(error: EbbError) -> Self {
        Self {
            error,
            issues: Vec::new(),
        }
    }
}

/// `new LifecycleDocumentError(format, issues)`; `format` is `CLE` or `OpenEoX`.
pub fn document_error(format: &str, issues: Vec<Value>) -> LifecycleError {
    let shown: Vec<String> = issues
        .iter()
        .take(5)
        .map(|issue| {
            let pointer = issue["pointer"].as_str().filter(|p| !p.is_empty());
            let message = issue["message"].as_str().unwrap_or_default();
            format!("{}: {message}", pointer.unwrap_or("/"))
        })
        .collect();
    let more = if issues.len() > 5 {
        format!("; and {} more", issues.len() - 5)
    } else {
        String::new()
    };
    let message = format!(
        "Invalid {format} document ({} problem(s)): {}{more}",
        issues.len(),
        shown.join("; ")
    );
    LifecycleError {
        // A subclass of `EbbError`, so without the documentation link.
        error: EbbError::plain(EbbErrorCode::DataUnavailable, message),
        issues,
    }
}

/// Options shared by the CLE and OpenEoX readers.
#[derive(Default)]
pub struct ReadOptions<'a> {
    /// HTTPS URL the document was read from.
    pub source: &'a str,
    /// UTC day that separates past from future dates. Defaults to today.
    pub as_of: Option<&'a str>,
}

pub fn pointer_of(path: &[&str]) -> String {
    path.iter()
        .map(|part| format!("/{}", pointer_segment(part)))
        .collect()
}

static TIMESTAMP: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(
        r"^[0-9]{4}-[0-9]{2}-[0-9]{2}T([01][0-9]|2[0-3]):[0-5][0-9]:[0-5][0-9](?:\.[0-9]+)?Z$",
    )
    .expect("a pattern")
});

/// A UTC timestamp `YYYY-MM-DDTHH:MM:SS[.fff]Z` naming a real day.
pub fn is_utc_timestamp(value: &Value) -> bool {
    value
        .as_str()
        .is_some_and(|text| TIMESTAMP.is_match(text) && is_iso_date(&Value::from(&text[..10])))
}

/// A `Value::String` is JSON text, as a string is in TypeScript.
pub fn parse_json_input(input: &Value, format: &str) -> Result<Value, LifecycleError> {
    match input.as_str() {
        Some(text) => js::parse(text).map_err(|_| {
            let issue = json!({ "pointer": "", "message": "the text is not valid JSON" });
            document_error(format, vec![issue])
        }),
        None => Ok(input.clone()),
    }
}

/// The checked `source` and `asOf`.
pub fn reader_options(options: &ReadOptions<'_>) -> Result<(String, String), EbbError> {
    let unavailable = |message| EbbError::new(EbbErrorCode::DataUnavailable, message);
    let Some(url) = js::url(options.source) else {
        return Err(unavailable(
            "Pass options.source: the HTTPS URL the document was read from.",
        ));
    };
    if url.protocol != "https:" || !url.username.is_empty() || !url.password.is_empty() {
        return Err(unavailable(
            "options.source must be an HTTPS URL without credentials.",
        ));
    }
    let as_of = options.as_of.map_or_else(today, str::to_owned);
    if !is_iso_date(&Value::from(as_of.clone())) {
        return Err(EbbError::new(
            EbbErrorCode::InvalidDate,
            "options.asOf must be a UTC day written as YYYY-MM-DD.",
        ));
    }
    Ok((url.href(), as_of))
}

/// Validate a component identifier and drop version, qualifiers and subpath.
pub fn component_identity(value: &str) -> Option<String> {
    if !value.starts_with("pkg:") {
        return None;
    }
    parse_purl(value)
        .and_then(|parsed| identity_of(&parsed))
        .ok()
}

fn hash(text: &str) -> String {
    let mut hash: u64 = 0xcbf2_9ce4_8422_2325;
    for byte in text.bytes() {
        hash = (hash ^ u64::from(byte)).wrapping_mul(0x100_0000_01b3);
    }
    format!("{hash:016x}")
}

pub struct DraftFields<'a> {
    /// `cle` or `openeox`.
    pub format: &'a str,
    pub purl: &'a str,
    pub vers: &'a str,
    pub event: &'a str,
    pub deadline: &'a str,
    pub key: &'a str,
    pub label: &'a str,
    pub summary: &'a str,
    pub sources: Vec<Value>,
    pub observed_at: &'a str,
    pub extension: Option<Value>,
}

static NOT_SLUG: LazyLock<Regex> = LazyLock::new(|| Regex::new("[^a-z0-9]+").expect("a pattern"));

/// Build one rule and return it with the registry problems it has.
pub fn draft_rule(fields: DraftFields<'_>) -> Result<(Value, Vec<String>), EbbError> {
    let parsed = parse_purl(fields.purl)?;
    let parts: Vec<&str> = [parsed.namespace.as_deref(), Some(parsed.name.as_str())]
        .into_iter()
        .flatten()
        .filter(|part| !part.is_empty())
        .collect();
    let slug = NOT_SLUG
        .replace_all(&parts.join("-").to_lowercase(), "-")
        .into_owned();
    let slug = slug.strip_prefix('-').unwrap_or(&slug);
    let slug = slug.strip_suffix('-').unwrap_or(slug);
    let slug = if slug.is_empty() { "component" } else { slug };
    let digest = hash(&format!("{}\n{}\n{}", fields.purl, fields.vers, fields.key));
    let low = matches!(
        fields.event,
        "scheduled-end-of-life" | "end-of-active-support" | "end-of-extended-support"
    );
    let mut rule = Map::new();
    let kind = parsed.kind.as_str();
    let id = format!("{kind}.{}.{slug}.{digest}", fields.format);
    for (key, value) in [
        ("id", Value::from(id)),
        ("ecosystem", kind.into()),
        ("purl", fields.purl.into()),
        ("vers", fields.vers.into()),
        ("event", fields.event.into()),
        ("title", fields.label.into()),
        ("summary", fields.summary.into()),
        ("severity", if low { "low" } else { "medium" }.into()),
        ("deadline", fields.deadline.into()),
        ("sources", fields.sources.into()),
        (
            "provenance",
            json!({
                "observedAt": fields.observed_at,
                "reviewedAt": fields.observed_at,
                "reviewer": "ebb-reader",
                "method": "upstream",
            }),
        ),
    ] {
        rule.insert(key.to_owned(), value);
    }
    if let Some(extension) = fields.extension {
        rule.insert(format!("x-{}", fields.format), extension);
    }
    let rule = Value::Object(rule);
    let problems = registry_v2_issues(&json!({
        "schemaVersion": REGISTRY_V2_SCHEMA_VERSION,
        "ecosystem": kind,
        "rules": [rule],
    }));
    Ok((rule, problems))
}

/// The document read: `{ format, identifiers, updatedAt, asOf, rules, skipped }`.
pub fn finish_read(
    format: &str,
    identifiers: &[String],
    updated_at: &str,
    as_of: &str,
    rules: Vec<Value>,
    skipped: Vec<Value>,
) -> Value {
    json!({
        "format": format,
        "identifiers": identifiers,
        "updatedAt": updated_at,
        "asOf": as_of,
        "rules": rules,
        "skipped": skipped,
    })
}

/// What `check` and `checkAll` of a document run on: the document's rules only, at its `asOf`.
pub fn client(read: &Value) -> Result<EbbInstance, EbbError> {
    let rules = read["rules"].as_array().cloned().unwrap_or_default();
    let as_of = read["asOf"].as_str().map(str::to_owned);
    create_ebb(vec![EcosystemInput::Rules(rules)], as_of)
}
