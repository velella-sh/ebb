//! Ported from `src/rule-guards.ts`.

use std::collections::HashSet;
use std::sync::LazyLock;

use regex::Regex;
use serde_json::{Map, Value};

use crate::errors::EbbError;
use crate::purl::js_trim;
use crate::registry::{PLAIN, js_string};
use crate::types::domain::{SourceLanguage, SymbolShape};

/// TypeScript's `RegistryValidationError`.
pub fn registry_validation_error(message: impl Into<String>) -> EbbError {
    EbbError::plain(PLAIN, message)
}

fn non_empty(value: Option<&Value>) -> bool {
    value
        .and_then(Value::as_str)
        .is_some_and(|text| !js_trim(text).is_empty())
}

fn filled(value: Option<&Value>) -> Option<&Vec<Value>> {
    value.and_then(Value::as_array).filter(|a| !a.is_empty())
}

/// Reviewed migration guidance with steps and verification.
pub fn is_migration_guidance(value: &Value) -> bool {
    let (Some(constraints), Some(steps), Some(verification)) = (
        filled(value.get("constraints")),
        filled(value.get("steps")),
        filled(value.get("verification")),
    ) else {
        return false;
    };
    let mut ids = HashSet::new();
    constraints.iter().all(|c| non_empty(Some(c)))
        && steps.iter().all(|step| {
            non_empty(step.get("id"))
                && non_empty(step.get("title"))
                && non_empty(step.get("instructions"))
                && matches!(
                    step.get("targets").and_then(Value::as_str),
                    Some("declaration" | "usages" | "all")
                )
                && ids.insert(step["id"].as_str().unwrap_or_default())
        })
        && verification
            .iter()
            .all(|command| non_empty(command.get("command")) && non_empty(command.get("purpose")))
}

fn language(value: &Map<String, Value>) -> &str {
    value
        .get("language")
        .and_then(Value::as_str)
        .unwrap_or_default()
}

fn module_language(value: &Map<String, Value>) -> bool {
    [
        "javascript",
        "typescript",
        "python",
        "go",
        "java",
        "kotlin",
        "rust",
        "csharp",
        "ruby",
        "php",
        "swift",
        "dart",
    ]
    .contains(&language(value))
}

fn is_symbol_matcher(value: &Map<String, Value>) -> bool {
    static SYMBOL_PATH: LazyLock<Regex> = LazyLock::new(|| {
        Regex::new(r"^[A-Za-z_$][A-Za-z0-9_$]*(?:\.[A-Za-z_$][A-Za-z0-9_$]*)*$")
            .expect("a constant pattern")
    });
    let fields = [
        "kind",
        "language",
        "module",
        "symbol",
        "shape",
        "option",
        "argument",
        "replacement",
    ];
    if !value.keys().all(|key| fields.contains(&key.as_str()))
        || !["javascript", "typescript", "python"].contains(&language(value))
        || (value.contains_key("module") && !non_empty(value.get("module")))
        || !value
            .get("symbol")
            .and_then(Value::as_str)
            .is_some_and(|symbol| SYMBOL_PATH.is_match(symbol))
    {
        return false;
    }
    let Some(shape) = value
        .get("shape")
        .and_then(Value::as_str)
        .filter(|shape| SymbolShape::ALL.iter().any(|s| s.as_str() == *shape))
    else {
        return false;
    };
    // Python has no constructors to reach as free functions and always names the receiver of a method.
    let shape_fits = match shape {
        "construct" => language(value) != "python",
        "method" => language(value) == "python",
        _ => true,
    };
    let fields_fit = if shape == "option" {
        non_empty(value.get("option"))
    } else {
        !value.contains_key("option") && !value.contains_key("argument")
    };
    let argument_fits = value.get("argument").is_none_or(|argument| {
        argument
            .as_f64()
            .is_some_and(|n| n.fract() == 0.0 && n >= 0.0)
    });
    shape_fits
        && fields_fit
        && argument_fits
        && (!value.contains_key("replacement") || non_empty(value.get("replacement")))
}

/// One of the supported source-usage matchers.
pub fn is_usage_matcher(value: &Value) -> bool {
    let Some(value) = value.as_object() else {
        return false;
    };
    if !SourceLanguage::ALL
        .iter()
        .any(|l| l.as_str() == language(value))
    {
        return false;
    }
    match value.get("kind").and_then(Value::as_str) {
        Some("import") => module_language(value) && non_empty(value.get("module")),
        Some("call") => {
            module_language(value)
                && non_empty(value.get("module"))
                && filled(value.get("targets"))
                    .is_some_and(|targets| targets.iter().all(|t| non_empty(Some(t))))
        }
        Some("symbol") => is_symbol_matcher(value),
        Some("config-key") => {
            non_empty(value.get("key"))
                && (!value.contains_key("valueIncludes") || non_empty(value.get("valueIncludes")))
        }
        _ => false,
    }
}

/// Validates a decoded registry against its definition and returns its rules.
pub fn validate_registry(
    value: &Value,
    schema_version: &str,
    is_rule: impl Fn(&Value) -> bool,
) -> Result<Vec<Value>, EbbError> {
    if !value.is_object() {
        return Err(registry_validation_error("Registry must be a JSON object."));
    }
    let found = value.get("schemaVersion");
    if found.and_then(Value::as_str) != Some(schema_version) {
        let found = match found {
            None | Some(Value::Null) => "missing".to_owned(),
            found => js_string(found),
        };
        return Err(registry_validation_error(format!(
            "Unsupported registry schema: {found}; expected {schema_version}."
        )));
    }
    let Some(rules) = value.get("rules").and_then(Value::as_array) else {
        return Err(registry_validation_error(
            "Registry rules must be an array.",
        ));
    };
    if let Some(index) = rules.iter().position(|rule| !is_rule(rule)) {
        return Err(registry_validation_error(format!(
            "Invalid registry rule at index {index}."
        )));
    }
    Ok(rules.clone())
}
