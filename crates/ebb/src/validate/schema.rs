//! The ajv standalone validators (`validator.generated.mjs`), interpreted over the same schema files. It covers
//! the keywords those schemas use, and reports errors with ajv's words, in ajv's order (`allErrors: true`).

use std::collections::{HashMap, HashSet};
use std::sync::{LazyLock, Mutex};

use regex::Regex;
use serde_json::{Value, json};

use crate::registry::js_number;

macro_rules! schemas {
    ($($name:literal),+) => {
        [$(include_str!(concat!("../../embedded/schemas/", $name, ".schema.json"))),+]
    };
}

static SCHEMAS: LazyLock<HashMap<String, Value>> = LazyLock::new(|| {
    let texts = schemas![
        "lifecycle/rule",
        "lifecycle/document",
        "lifecycle/declaration",
        "lifecycle/runtime-support",
        "lifecycle/image-variants",
        "evidence-resolution.v1",
        "support-context.v1",
        "lifecycle-consequences.v1",
        "python-compatibility.v1",
        "javascript-compatibility.v1",
        "database-driver-compatibility.v1",
        "kubernetes-compatibility.v1",
        "gpu-compatibility.v1",
        "decision-diff.v1"
    ];
    texts
        .iter()
        .map(|text| {
            let schema: Value = serde_json::from_str(text).expect("a schema of this package");
            let id = schema["$id"].as_str().expect("every schema has an id");
            (id.to_owned(), schema)
        })
        .collect()
});

/// A schema pattern, with JavaScript's `\d`, `\w`, `\s` and `.` spelled out for the Rust engine.
fn pattern(source: &str) -> Regex {
    static CACHE: LazyLock<Mutex<HashMap<String, Regex>>> = LazyLock::new(Mutex::default);
    let mut cache = CACHE
        .lock()
        .unwrap_or_else(std::sync::PoisonError::into_inner);
    if let Some(found) = cache.get(source) {
        return found.clone();
    }
    const SPACE: &str = r"\t\n\x0B\x0C\r \u{A0}\u{1680}\u{2000}-\u{200A}\u{2028}\u{2029}\u{202F}\u{205F}\u{3000}\u{FEFF}";
    let mut out = String::new();
    let mut class = false;
    let mut chars = source.chars();
    while let Some(c) = chars.next() {
        match c {
            '\\' => match chars.next() {
                Some('d') => out.push_str("[0-9]"),
                Some('w') => out.push_str("[A-Za-z0-9_]"),
                Some('s') => out.push_str(&format!("[{SPACE}]")),
                Some('S') => out.push_str(&format!("[^{SPACE}]")),
                Some('/') => out.push('/'),
                Some(other) => out.extend(['\\', other]),
                None => out.push('\\'),
            },
            '[' if class => out.push_str("\\["),
            '[' | ']' => {
                class = c == '[';
                out.push(c);
            }
            '.' if !class => out.push_str(r"[^\n\r\u{2028}\u{2029}]"),
            c => out.push(c),
        }
    }
    let regex = Regex::new(&out).expect("a schema pattern");
    cache.insert(source.to_owned(), regex.clone());
    regex
}

/// One ajv error object.
#[derive(Clone, Debug)]
pub struct SchemaError {
    pub instance_path: String,
    pub keyword: &'static str,
    pub message: String,
    pub params: Value,
}

/// The property names a schema and its subschemas evaluated, for `unevaluatedProperties`.
type Evaluated = HashSet<String>;

/// Says whether a string satisfies the named `format`, as the formats given to ajv do.
pub type Format = fn(&str, &str) -> bool;

struct Run {
    errors: Vec<SchemaError>,
    format: Option<Format>,
}

impl Run {
    fn add(
        &mut self,
        path: &str,
        keyword: &'static str,
        message: impl Into<String>,
        params: Value,
    ) {
        self.errors.push(SchemaError {
            instance_path: path.to_owned(),
            keyword,
            message: message.into(),
            params,
        });
    }
}

fn type_is(value: &Value, name: &str) -> bool {
    match name {
        "object" => value.is_object(),
        "array" => value.is_array(),
        "string" => value.is_string(),
        "number" => value.is_number(),
        "integer" => value.as_f64().is_some_and(|n| n.fract() == 0.0),
        "boolean" => value.is_boolean(),
        "null" => value.is_null(),
        _ => false,
    }
}

/// Deep equality where `1` and `1.0` are the same number.
fn equal(left: &Value, right: &Value) -> bool {
    match (left, right) {
        (Value::Number(a), Value::Number(b)) => a.as_f64() == b.as_f64(),
        (Value::Array(a), Value::Array(b)) => {
            a.len() == b.len() && a.iter().zip(b).all(|(a, b)| equal(a, b))
        }
        (Value::Object(a), Value::Object(b)) => {
            a.len() == b.len()
                && a.iter()
                    .all(|(key, a)| b.get(key).is_some_and(|b| equal(a, b)))
        }
        _ => left == right,
    }
}

fn child(path: &str, key: &str) -> String {
    format!("{path}/{}", key.replace('~', "~0").replace('/', "~1"))
}

fn resolve<'a>(root: &'a Value, reference: &str) -> (&'a Value, &'a Value) {
    let (id, pointer) = reference.split_once('#').unwrap_or((reference, ""));
    let root = if id.is_empty() { root } else { &SCHEMAS[id] };
    (root, root.pointer(pointer).expect("a schema reference"))
}

fn count_items(count: u64, what: &str, fewer: bool) -> String {
    let side = if fewer { "fewer" } else { "more" };
    format!("must NOT have {side} than {count} {what}")
}

fn evaluate(run: &mut Run, root: &Value, schema: &Value, data: &Value, path: &str) -> Evaluated {
    let mut evaluated = Evaluated::new();
    let schema = match schema {
        Value::Object(schema) => schema,
        Value::Bool(false) => {
            run.add(path, "false schema", "boolean schema is false", json!({}));
            return evaluated;
        }
        _ => return evaluated,
    };
    let types: Vec<&str> = match schema.get("type") {
        Some(Value::String(name)) => vec![name],
        Some(Value::Array(names)) => names.iter().filter_map(Value::as_str).collect(),
        _ => Vec::new(),
    };
    let has = |keys: &[&str]| keys.iter().any(|key| schema.contains_key(*key));
    let numbers = has(&["minimum", "maximum"]);
    let strings = has(&["minLength", "pattern"]);
    let arrays = has(&["maxItems", "minItems", "items", "uniqueItems"]);
    let objects = has(&[
        "minProperties",
        "required",
        "propertyNames",
        "additionalProperties",
        "properties",
        "patternProperties",
        "dependentRequired",
        "unevaluatedProperties",
    ]);
    let mismatched = !types.is_empty() && !types.iter().any(|name| type_is(data, name));
    // ajv leaves the type error to the keyword group of a single type that has one.
    let deferred = match types.as_slice() {
        ["number"] if numbers => Some("number"),
        ["string"] if strings => Some("string"),
        ["array"] if arrays => Some("array"),
        ["object"] if objects => Some("object"),
        _ => None,
    };
    let type_error = |run: &mut Run| {
        let name = types.join(",");
        run.add(path, "type", format!("must be {name}"), json!({}));
    };
    if mismatched && deferred.is_none() {
        type_error(run);
    }

    if let Some(reference) = schema.get("$ref").and_then(Value::as_str) {
        // ajv merges what `$ref` and `allOf` evaluate at compile time, so it counts even when they fail.
        let (root, target) = resolve(root, reference);
        evaluated.extend(evaluate(run, root, target, data, path));
    }
    if let Some(expected) = schema.get("const")
        && !equal(expected, data)
    {
        run.add(path, "const", "must be equal to constant", json!({}));
    }
    if let Some(Value::Array(allowed)) = schema.get("enum")
        && !allowed.iter().any(|item| equal(item, data))
    {
        let message = "must be equal to one of the allowed values";
        run.add(path, "enum", message, json!({}));
    }
    if let Some(negated) = schema.get("not") {
        let before = run.errors.len();
        evaluate(run, root, negated, data, path);
        let passed = run.errors.len() == before;
        run.errors.truncate(before);
        if passed {
            run.add(path, "not", "must NOT be valid", json!({}));
        }
    }
    for keyword in ["anyOf", "oneOf"] {
        let Some(Value::Array(branches)) = schema.get(keyword) else {
            continue;
        };
        let before = run.errors.len();
        let mut passed = 0;
        for branch in branches {
            let start = run.errors.len();
            let found = evaluate(run, root, branch, data, path);
            if run.errors.len() == start {
                passed += 1;
                evaluated.extend(found);
            }
        }
        if keyword == "anyOf" && passed > 0 || keyword == "oneOf" && passed == 1 {
            run.errors.truncate(before);
        } else if keyword == "anyOf" {
            let message = "must match a schema in anyOf";
            run.add(path, "anyOf", message, json!({}));
        } else {
            let message = "must match exactly one schema in oneOf";
            run.add(path, "oneOf", message, json!({}));
        }
    }
    if let Some(Value::Array(all)) = schema.get("allOf") {
        for branch in all {
            evaluated.extend(evaluate(run, root, branch, data, path));
        }
    }
    if let Some(condition) = schema.get("if") {
        let before = run.errors.len();
        let found = evaluate(run, root, condition, data, path);
        let holds = run.errors.len() == before;
        run.errors.truncate(before);
        if holds {
            evaluated.extend(found);
        }
        let clause = if holds { "then" } else { "else" };
        if let Some(branch) = schema.get(clause) {
            let found = evaluate(run, root, branch, data, path);
            if run.errors.len() == before {
                evaluated.extend(found);
            } else {
                let message = format!("must match \"{clause}\" schema");
                run.add(path, "if", message, json!({}));
            }
        }
    }

    let limit = |key: &str| schema.get(key).and_then(Value::as_u64);
    match data {
        Value::Number(number) => {
            let value = number.as_f64().unwrap_or(f64::NAN);
            for (key, operator) in [("maximum", "<="), ("minimum", ">=")] {
                let Some(bound) = schema.get(key).and_then(Value::as_f64) else {
                    continue;
                };
                if (key == "maximum" && value > bound) || (key == "minimum" && value < bound) {
                    let message = format!("must be {operator} {}", js_number(bound));
                    run.add(path, "minimum", message, json!({}));
                }
            }
        }
        Value::String(text) => {
            if let Some(least) = limit("minLength")
                && (text.chars().count() as u64) < least
            {
                let message = count_items(least, "characters", true);
                run.add(path, "minLength", message, json!({}));
            }
            if let Some(source) = schema.get("pattern").and_then(Value::as_str)
                && !pattern(source).is_match(text)
            {
                let message = format!("must match pattern \"{source}\"");
                run.add(path, "pattern", message, json!({}));
            }
            if let Some(accepts) = run.format
                && let Some(name) = schema.get("format").and_then(Value::as_str)
                && !accepts(name, text)
            {
                let message = format!("must match format \"{name}\"");
                run.add(path, "format", message, json!({ "format": name }));
            }
        }
        Value::Array(list) => {
            if let Some(most) = limit("maxItems")
                && (list.len() as u64) > most
            {
                let message = count_items(most, "items", false);
                run.add(path, "maxItems", message, json!({}));
            }
            if let Some(least) = limit("minItems")
                && (list.len() as u64) < least
            {
                let message = count_items(least, "items", true);
                run.add(path, "minItems", message, json!({}));
            }
            if let Some(items) = schema.get("items") {
                for (index, item) in list.iter().enumerate() {
                    evaluate(run, root, items, item, &format!("{path}/{index}"));
                }
            }
            if schema.get("uniqueItems") == Some(&Value::Bool(true)) {
                unique(run, path, list, schema.get("items"));
            }
        }
        Value::Object(fields) => {
            if let Some(least) = limit("minProperties")
                && (fields.len() as u64) < least
            {
                let message = count_items(least, "properties", true);
                run.add(path, "minProperties", message, json!({}));
            }
            for name in schema
                .get("required")
                .and_then(Value::as_array)
                .into_iter()
                .flatten()
                .filter_map(Value::as_str)
            {
                if !fields.contains_key(name) {
                    let message = format!("must have required property '{name}'");
                    run.add(
                        path,
                        "required",
                        message,
                        json!({ "missingProperty": name }),
                    );
                }
            }
            if let Some(names) = schema.get("propertyNames") {
                for key in fields.keys() {
                    let before = run.errors.len();
                    evaluate(run, root, names, &Value::String(key.clone()), path);
                    if run.errors.len() > before {
                        let message = "property name must be valid";
                        run.add(
                            path,
                            "propertyNames",
                            message,
                            json!({ "propertyName": key }),
                        );
                    }
                }
            }
            let properties = schema.get("properties").and_then(Value::as_object);
            let patterns = schema.get("patternProperties").and_then(Value::as_object);
            let known = |key: &str| {
                properties.is_some_and(|p| p.contains_key(key))
                    || patterns
                        .is_some_and(|p| p.keys().any(|source| pattern(source).is_match(key)))
            };
            if let Some(additional) = schema.get("additionalProperties") {
                for (key, value) in fields {
                    if known(key) {
                        continue;
                    }
                    if additional == &Value::Bool(false) {
                        let message = "must NOT have additional properties";
                        let params = json!({ "additionalProperty": key });
                        run.add(path, "additionalProperties", message, params);
                    } else {
                        evaluate(run, root, additional, value, &child(path, key));
                    }
                    evaluated.insert(key.clone());
                }
            }
            for (key, subschema) in properties.into_iter().flatten() {
                if let Some(value) = fields.get(key) {
                    evaluate(run, root, subschema, value, &child(path, key));
                    evaluated.insert(key.clone());
                }
            }
            for (source, subschema) in patterns.into_iter().flatten() {
                for (key, value) in fields {
                    if pattern(source).is_match(key) {
                        evaluate(run, root, subschema, value, &child(path, key));
                        evaluated.insert(key.clone());
                    }
                }
            }
            if let Some(Value::Object(dependencies)) = schema.get("dependentRequired") {
                for (present, needed) in dependencies {
                    if !fields.contains_key(present) {
                        continue;
                    }
                    let needed: Vec<&str> = needed
                        .as_array()
                        .into_iter()
                        .flatten()
                        .filter_map(Value::as_str)
                        .collect();
                    for name in &needed {
                        if fields.contains_key(*name) {
                            continue;
                        }
                        let what = if needed.len() == 1 {
                            "property"
                        } else {
                            "properties"
                        };
                        let message = format!(
                            "must have {what} {} when property {present} is present",
                            needed.join(", ")
                        );
                        let params = json!({ "missingProperty": name });
                        run.add(path, "dependentRequired", message, params);
                    }
                }
            }
            if let Some(rest) = schema.get("unevaluatedProperties") {
                for (key, value) in fields {
                    if evaluated.contains(key) {
                        continue;
                    }
                    if rest == &Value::Bool(false) {
                        let message = "must NOT have unevaluated properties";
                        let params = json!({ "unevaluatedProperty": key });
                        run.add(path, "unevaluatedProperties", message, params);
                    } else {
                        evaluate(run, root, rest, value, &child(path, key));
                    }
                }
                evaluated.extend(fields.keys().cloned());
            }
        }
        _ => {}
    }
    if mismatched && deferred.is_some() {
        type_error(run);
    }
    evaluated
}

/// One error for the first duplicate, naming the indexes as the two ajv loops do.
fn unique(run: &mut Run, path: &str, list: &[Value], items: Option<&Value>) {
    let scalar = items
        .and_then(|items| items["type"].as_str())
        .filter(|name| *name != "object" && *name != "array");
    let found = (0..list.len()).rev().find_map(|i| {
        if let Some(name) = scalar {
            // ajv's loop for scalar items passes over elements of another type.
            if !type_is(&list[i], name) {
                return None;
            }
            let later = (i + 1..list.len()).find(|j| equal(&list[i], &list[*j]))?;
            Some((later, i))
        } else {
            let earlier = (0..i).rev().find(|j| equal(&list[i], &list[*j]))?;
            Some((earlier, i))
        }
    });
    if let Some((first, second)) = found {
        let message =
            format!("must NOT have duplicate items (items ## {first} and {second} are identical)");
        run.add(path, "uniqueItems", message, json!({}));
    }
}

/// Validates `data` against the schema with this `$id`. No errors means valid.
pub fn validate(id: &str, data: &Value) -> Vec<SchemaError> {
    let schema = &SCHEMAS[id];
    let mut run = Run {
        errors: Vec::new(),
        format: None,
    };
    evaluate(&mut run, schema, schema, data, "");
    run.errors
}

/// Validates `data` against a schema this package does not embed, such as a vendored one. A `$ref` must stay
/// inside `schema`; `format` checks the strings that name one.
pub fn validate_schema(schema: &Value, data: &Value, format: Format) -> Vec<SchemaError> {
    let mut run = Run {
        errors: Vec::new(),
        format: Some(format),
    };
    evaluate(&mut run, schema, schema, data, "");
    run.errors
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_given_schema_follows_its_refs_and_formats() {
        let schema = json!({
            "definitions": { "day": { "type": "string", "format": "day" } },
            "properties": { "at": { "$ref": "#/definitions/day" } },
        });
        let day: Format = |name, text| name == "day" && text == "monday";
        assert!(validate_schema(&schema, &json!({ "at": "monday" }), day).is_empty());
        let errors = validate_schema(&schema, &json!({ "at": "soon" }), day);
        assert_eq!(errors[0].message, "must match format \"day\"");
        assert_eq!(errors[0].instance_path, "/at");
    }
}
