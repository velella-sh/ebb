//! Ported from `src/validate/declaration.ts`.

use std::sync::LazyLock;

use regex::Regex;
use serde_json::{Map, Value};

use super::issues::{Issue, error_pointer};
use super::{js, schema};
use crate::errors::EbbError;
use crate::purl::normalize_purl;

pub const DECLARATION_SCHEMA_ID: &str =
    "https://velella.sh/ebb/schemas/lifecycle/declaration.schema.json";

pub const MILESTONE_NAMES: [&str; 4] = [
    "endOfActiveSupport",
    "endOfSupport",
    "endOfExtendedSupport",
    "endOfLife",
];

/// A `DeclarationError` (whose message is the issue's id), or an error of a module it calls.
#[derive(Debug)]
pub enum DeclarationError {
    Issue(Issue),
    Other(EbbError),
}

impl From<EbbError> for DeclarationError {
    fn from(error: EbbError) -> Self {
        Self::Other(error)
    }
}

pub fn declaration_issue(requirement: &str, pointer: &str, message: &str) -> Issue {
    Issue {
        id: format!("ELF-DECLARATION-{requirement}"),
        pointer: pointer.to_owned(),
        message: message.to_owned(),
    }
}

pub fn https(value: &str) -> Option<js::Url> {
    js::url(value).filter(|url| {
        url.protocol == "https:" && url.username.is_empty() && url.password.is_empty()
    })
}

pub fn declaration_structure(input: &Value) -> Vec<Issue> {
    let errors = schema::validate(DECLARATION_SCHEMA_ID, input);
    let both = input.get("cle").is_some() && input.get("lines").is_some();
    // An unsuccessful oneOf includes errors for both legal forms; the oneOf error describes the choice.
    errors
        .iter()
        .filter(|error| {
            !error.instance_path.is_empty()
                || error.keyword != "required"
                || !matches!(
                    error.params["missingProperty"].as_str(),
                    Some("lines" | "cle")
                )
        })
        .map(|error| {
            let field = error_pointer(error);
            if field.is_empty() && error.keyword == "oneOf" {
                let (code, pointer) = if both { ("06", "/cle") } else { ("02", "") };
                return declaration_issue(code, pointer, "provide exactly one of lines or cle");
            }
            let milestone = field
                .strip_prefix("/lines/")
                .and_then(|rest| rest.split_once('/'))
                .is_some_and(|(index, rest)| {
                    !index.is_empty()
                        && index.bytes().all(|b| b.is_ascii_digit())
                        && rest.starts_with("endOf")
                });
            let code = if field == "/cle" {
                "06"
            } else if milestone {
                "03"
            } else if field.starts_with("/lines") {
                "02"
            } else {
                "01"
            };
            declaration_issue(code, &field, &error.message)
        })
        .collect()
}

static NPM_NAME: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"^(?:@[a-z0-9._-]+/)?[a-z0-9._-]+$").expect("a pattern"));
static PYPI_NAME: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"^[A-Za-z0-9](?:[A-Za-z0-9._-]*[A-Za-z0-9])?$").expect("a pattern")
});
static SEPARATORS: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"[-_.]+").expect("a pattern"));

pub fn manifest_component(format: &str, name: Option<&Value>) -> Result<String, DeclarationError> {
    let npm = format == "npm";
    let valid = if npm { &NPM_NAME } else { &PYPI_NAME };
    let Some(name) = name
        .and_then(Value::as_str)
        .filter(|name| valid.is_match(name))
    else {
        return Err(DeclarationError::Issue(declaration_issue(
            "04",
            if npm { "/name" } else { "/project/name" },
            "provide a valid package name",
        )));
    };
    let normalized = if npm {
        name.strip_prefix('@')
            .map_or_else(|| name.to_owned(), |rest| format!("%40{rest}"))
    } else {
        SEPARATORS.replace_all(name, "-").into_owned()
    };
    Ok(normalize_purl(&format!("pkg:{format}/{normalized}"))?)
}

pub fn declaration_reference(value: &str) -> Result<String, DeclarationError> {
    let path = value.strip_prefix("./").unwrap_or(value);
    if !path.ends_with(".json")
        || path.contains(|c: char| "\\:%?#".contains(c) || c.is_control())
        || path
            .split('/')
            .any(|part| part.is_empty() || part == "." || part == "..")
    {
        return Err(DeclarationError::Issue(declaration_issue(
            "04",
            "/lifecycle",
            "use a local JSON path inside the package",
        )));
    }
    Ok(path.to_owned())
}

pub fn expand_declaration(
    component: &str,
    value: &Value,
    pointer: &str,
) -> Result<Value, DeclarationError> {
    let Some(fields) = value
        .as_object()
        .filter(|f| !f.contains_key("$schema") && !f.contains_key("component"))
    else {
        return Err(DeclarationError::Issue(declaration_issue(
            "04",
            pointer,
            "use an object without $schema or component",
        )));
    };
    let mut expanded = Map::new();
    expanded.insert("$schema".to_owned(), DECLARATION_SCHEMA_ID.into());
    expanded.insert("component".to_owned(), component.into());
    expanded.extend(fields.clone());
    Ok(expanded.into())
}
