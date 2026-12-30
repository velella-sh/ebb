//! Ported from `src/data-update/rule-output.ts`. Rules stay `Value`, so their keys keep their order.

use serde_json::{Map, Value};

use crate::registry::js_string;

fn promoted(path: &str) -> Option<&'static str> {
    Some(match path {
        "x-usage.scope" => "usageScope",
        "x-ical.sequence" => "calendarSequence",
        "x-ruby.estimated" => "estimated",
        _ => return None,
    })
}

/// Project historical v2 input onto the current wire shape without changing signed data.
pub fn rule_output(rule: &Value) -> Value {
    let Some(object) = rule.as_object() else {
        return rule.clone();
    };
    let mut result = object.clone();
    if let Some(lines) = object
        .get("x-release-line-deadlines")
        .filter(|v| !v.is_null())
    {
        if result
            .get("releaseLineDeadlines")
            .is_none_or(Value::is_null)
        {
            result.insert("releaseLineDeadlines".to_owned(), lines.clone());
        }
        result.shift_remove("x-release-line-deadlines");
    }
    let keys: Vec<String> = result
        .keys()
        .filter(|key| key.starts_with("x-"))
        .cloned()
        .collect();
    for key in keys {
        let Some(hints) = result[&key].as_object().cloned() else {
            continue;
        };
        let mut kept: Map<String, Value> = hints.clone();
        let mut changed = false;
        for (field, hint) in &hints {
            let path = format!("{key}.{}", js_string(Some(&field.as_str().into())));
            let target = if field == "endOfLifeMonth" {
                Some("endOfLifeMonth")
            } else {
                promoted(&path)
            };
            let identity = matches!(
                path.as_str(),
                "x-npm.package" | "x-dart.package" | "x-github-actions.action"
            );
            if target.is_none() && !identity {
                continue;
            }
            changed = true;
            if let Some(target) = target
                && !result.contains_key(target)
            {
                result.insert(target.to_owned(), hint.clone());
            }
            kept.shift_remove(field);
        }
        if changed {
            if kept.is_empty() {
                result.shift_remove(&key);
            } else {
                result.insert(key, Value::Object(kept));
            }
        }
    }
    Value::Object(result)
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn promotes_hints_and_drops_identities() {
        let rule =
            json!({ "x-npm": { "package": "a" }, "x-ruby": { "estimated": true, "other": 1 } });
        assert_eq!(
            rule_output(&rule),
            json!({ "x-ruby": { "other": 1 }, "estimated": true })
        );
    }
}
