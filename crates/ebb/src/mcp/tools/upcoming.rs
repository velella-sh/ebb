//! Ported from `src/mcp/tools/upcoming.ts`.

use indexmap::IndexSet;
use serde_json::{Map, Value, json};

use super::{as_of_arg, reply_json, text};
use crate::errors::EbbError;
use crate::mcp::format::{evidence_rule, rule_evidence};
use crate::purl::{js_trim, parse_purl};
use crate::upcoming::{UpcomingOptions, upcoming};

pub(super) fn call(args: &Map<String, Value>) -> Result<Value, EbbError> {
    let given = |key| text(args, key).map(js_trim);
    let within = given("within").map(Value::from);
    let filter = |key| {
        given(key)
            .filter(|value| !value.is_empty())
            .map(|value| vec![value.to_owned()])
    };
    let (ecosystem, purls) = (filter("ecosystem"), filter("purl"));
    let as_of = as_of_arg(args)?;
    if let Some(purl) = given("purl")
        && purl.to_lowercase().starts_with("pkg:")
    {
        parse_purl(purl)?;
    }
    let found = upcoming(&UpcomingOptions {
        within: within.as_ref(),
        ecosystem: ecosystem.as_deref(),
        purls: purls.as_deref(),
        as_of,
        rules: None,
    })?;
    let mut events = Vec::new();
    for item in found["items"].as_array().into_iter().flatten() {
        let field = |key: &str| item[key].as_str().unwrap_or_default();
        let rule = evidence_rule(field("ecosystem"), field("ruleId"))?;
        let mut event = item.clone();
        for (key, value) in rule_evidence(rule.as_deref()) {
            event[key.as_str()] = value;
        }
        events.push(event);
    }
    let result = json!({ "asOf": found["asOf"], "count": found["count"], "events": events });
    let urls: IndexSet<&str> = events
        .iter()
        .flat_map(|event| event["sources"].as_array().into_iter().flatten())
        .filter_map(|source| source["url"].as_str())
        .collect();
    let mut structured = result.clone();
    structured["sourceUrls"] = json!(urls);
    Ok(reply_json(&result, structured))
}
