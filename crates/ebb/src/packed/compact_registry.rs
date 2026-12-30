//! Ported from `src/packed/compact-registry.ts`: the npm package's compact registries.

use serde_json::{Map, Value};

use crate::errors::{EbbError, EbbErrorCode};

fn invalid(message: &str) -> EbbError {
    EbbError::new(EbbErrorCode::DataUnavailable, message)
}

fn lookup<'a>(strings: &'a [String], index: &Value) -> Option<&'a String> {
    let index = index.as_f64().filter(|n| n.fract() == 0.0 && *n >= 0.0)?;
    strings.get(index as usize)
}

pub fn decode_registry_rule(value: &Value, strings: &[String]) -> Result<Value, EbbError> {
    let decode = |item: &Value| decode_registry_rule(item, strings);
    Ok(match value {
        Value::Array(items) => match items.as_slice() {
            [Value::Null, index @ Value::Number(_)] => lookup(strings, index)
                .ok_or_else(|| invalid("Invalid compact registry string reference"))?
                .clone()
                .into(),
            [Value::Null, index @ Value::Number(_), Value::String(part)] => lookup(strings, index)
                .filter(|template| template.contains("{}"))
                .ok_or_else(|| invalid("Invalid compact registry template"))?
                .replacen("{}", part, 1)
                .into(),
            // Literal arrays starting with null are escaped by a leading null.
            items => {
                let items = match items.split_first() {
                    Some((Value::Null, rest)) => rest,
                    _ => items,
                };
                Value::Array(items.iter().map(decode).collect::<Result<_, _>>()?)
            }
        },
        Value::Object(object) => Value::Object(
            object
                .iter()
                .map(|(key, item)| Ok((key.clone(), decode(item)?)))
                .collect::<Result<Map<_, _>, EbbError>>()?,
        ),
        value => value.clone(),
    })
}

/// Consumers always receive full registry objects.
pub fn decode_registry(value: &Value) -> Result<Value, EbbError> {
    if value["encoding"] != "ebb.registry.compact.v1" {
        return Ok(value.clone());
    }
    let strings: Option<Vec<String>> = value["strings"].as_array().and_then(|strings| {
        strings
            .iter()
            .map(|item| item.as_str().map(str::to_owned))
            .collect()
    });
    let (Some(strings), Some(rules)) = (strings, value["rules"].as_array()) else {
        return Err(invalid("Invalid compact registry"));
    };
    let mut registry = value.as_object().cloned().unwrap_or_default();
    registry.shift_remove("encoding");
    registry.shift_remove("strings");
    registry.shift_remove("rules");
    let rules: Vec<Value> = rules
        .iter()
        .map(|rule| decode_registry_rule(rule, &strings))
        .collect::<Result<_, _>>()?;
    registry.insert("rules".to_owned(), rules.into());
    Ok(Value::Object(registry))
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn decodes_references_templates_and_escaped_arrays() {
        let packed = json!({
            "encoding": "ebb.registry.compact.v1",
            "strings": ["npm", "v{}"],
            "rules": [{ "a": [null, 0], "b": [null, 1, "2"], "c": [null, null, 3] }],
        });
        let registry = decode_registry(&packed).unwrap();
        assert_eq!(
            registry["rules"][0],
            json!({ "a": "npm", "b": "v2", "c": [null, 3] })
        );
        assert!(decode_registry_rule(&json!([null, 9]), &[]).is_err());
    }
}
