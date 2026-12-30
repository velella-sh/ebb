//! Ported from `src/mcp/tools/sources.ts`.

use serde_json::{Map, Value};

use super::{as_of_arg, error, reply_json, trimmed};
use crate::errors::{EbbError, EbbErrorCode};
use crate::mcp::format::{evidence_rule, rule_evidence};
use crate::sources_of::{SourcesOfOptions, sources_of};

pub(super) fn call(args: &Map<String, Value>) -> Result<Value, EbbError> {
    let rule_id = trimmed(args, "ruleId");
    if rule_id.is_empty() {
        let mut refusal = error(
            EbbErrorCode::RuleNotFound,
            "Missing required parameter 'ruleId'.",
        );
        refusal.suggested_step = Some("Pass a rule ID returned by ebb rules.".into());
        return Err(refusal);
    }
    let options = SourcesOfOptions {
        as_of: as_of_arg(args)?,
        ..SourcesOfOptions::default()
    };
    let mut result = sources_of(rule_id, &options)?;
    let ecosystem = result["ecosystem"].as_str().unwrap_or_default();
    let rule = evidence_rule(ecosystem, rule_id)?;
    for (key, value) in rule_evidence(rule.as_deref()) {
        result[key.as_str()] = value;
    }
    let mut structured = result.clone();
    structured["sourceUrls"] = result["sources"]
        .as_array()
        .into_iter()
        .flatten()
        .map(|source| source["url"].clone())
        .collect();
    Ok(reply_json(&result, structured))
}
