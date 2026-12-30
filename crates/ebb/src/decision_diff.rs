//! Ported from `src/decision-diff.ts`.

use std::sync::Arc;

use indexmap::{IndexMap, IndexSet};
use serde_json::{Map, Value, json};

use crate::as_of::as_of;
use crate::check_core::{resolve_version_for_check, version_for_check};
use crate::data::load::rule_ecosystems;
use crate::data::loader::DataLoader;
use crate::data_bundle::sha256_hex;
use crate::data_source::{DataSourceOptions, resolve_active_data_sync};
use crate::diff::{DiffRulesOptions, diff_rules};
use crate::errors::{EbbError, EbbErrorCode};
use crate::purl::{js_cmp, normalize_purl, purl_identity};
use crate::purl_alias::registered_rule_alias;
use crate::registry::{check_registry_v2, parse_day};
use crate::rule_match::Rule;
use crate::support_context::{
    ResolveSupportContextInput, normalize_support_context, resolve_support_context,
};
use crate::version::VERSION;

pub struct DecisionDiffOptions<'a> {
    pub purl: &'a str,
    pub version: Option<&'a str>,
    pub context: Option<&'a Value>,
    pub from: &'a str,
    pub to: &'a str,
    /// Each is `"bundled"`, a cached data version, the path of a registry file, or such a document.
    pub from_snapshot: &'a Value,
    pub to_snapshot: &'a Value,
    pub cache_directory: Option<&'a str>,
}

struct Snapshot {
    identity: Value,
    verification: &'static str,
    rules: Vec<Arc<Rule>>,
    raw: Vec<Value>,
    claims: Vec<Value>,
    fixes: Vec<Value>,
}

fn identity(verification: &str, version: Option<&str>, digest: Option<&str>) -> Value {
    json!({ "verification": verification, "version": version, "contentDigest": digest })
}

fn load_snapshot(
    snapshot: &Value,
    identities: &[String],
    cache_directory: Option<&str>,
) -> Result<Snapshot, EbbError> {
    let mut documents: Vec<Arc<Value>> = Vec::new();
    let path = snapshot.as_str();
    let (found, verification) = if path.is_none_or(|path| path.ends_with(".json")) {
        let value = match path {
            None => snapshot.clone(),
            Some(path) => std::fs::read_to_string(path)
                .map_err(|error| error.to_string())
                .and_then(|text| serde_json::from_str(&text).map_err(|error| error.to_string()))
                .map_err(|message| {
                    EbbError::new(
                        EbbErrorCode::DataUnavailable,
                        format!("Cannot read snapshot {path}: {message}"),
                    )
                })?,
        };
        check_registry_v2(&value)?;
        let digest = sha256_hex(value.to_string());
        documents.push(Arc::new(value));
        (
            identity("caller-supplied", None, Some(&digest)),
            "caller-supplied",
        )
    } else {
        let data = resolve_active_data_sync(&DataSourceOptions {
            pinned_version: path.map(str::to_owned),
            cache_directory: cache_directory.map(str::to_owned),
            ..DataSourceOptions::default()
        })?;
        let mut ecosystems = IndexSet::new();
        for id in identities {
            ecosystems.extend(rule_ecosystems(id, None)?);
            ecosystems.extend(data.registry_owners(id).into_iter().flatten());
        }
        for ecosystem in ecosystems {
            // A snapshot without this registry has no coverage for it.
            if let Ok(document) = data.read(&format!("registry/{ecosystem}.json")) {
                documents.push(document);
            }
        }
        let verification = if data.info.source == "bundled" {
            "bundled"
        } else {
            "signed"
        };
        let found = identity(
            verification,
            Some(&data.info.version),
            data.info.content_digest.as_deref(),
        );
        (found, verification)
    };

    let list = |value: &Value| value.as_array().cloned().unwrap_or_default();
    let mut rules = Vec::new();
    let mut raw = Vec::new();
    let mut claims = Vec::new();
    let mut fixes = Vec::new();
    for document in &documents {
        for rule in list(&document["rules"]) {
            let purl = rule["purl"].as_str().unwrap_or_default();
            if !identities.contains(&purl_identity(&normalize_purl(purl)?)?) {
                continue;
            }
            // The snapshot is the evidence cutoff: `as_of` must not hide its rules by observation day.
            let mut rule = rule;
            rule["purl"] = identities[0].clone().into();
            let mut provenance = rule["provenance"].as_object().cloned().unwrap_or_default();
            provenance.insert("observedAt".into(), "0000-01-01".into());
            rule["provenance"] = provenance.into();
            rules.push(Rule::from_value(&rule)?);
            raw.push(rule);
        }
        claims.extend(list(&document["supportContext"]["claims"]));
        fixes.extend(list(&document["supportContext"]["fixes"]));
    }
    Ok(Snapshot {
        identity: found,
        verification,
        rules,
        raw,
        claims,
        fixes,
    })
}

fn list<'a>(value: &'a Value, key: &str) -> &'a [Value] {
    value[key].as_array().map_or(&[][..], Vec::as_slice)
}

fn source_urls(evaluation: &Value) -> Vec<&str> {
    let mut urls: Vec<&str> = list(evaluation, "sources")
        .iter()
        .filter_map(|source| source["url"].as_str())
        .collect();
    urls.sort_by(|a, b| js_cmp(a, b));
    urls
}

/// Everything that counts as the decision; rule ids and sources are evidence.
fn decision(e: &Value) -> [&Value; 4] {
    [&e["outcome"], &e["deadline"], &e["precision"], &e["layers"]]
}

fn sorted_ids(rules: &Value) -> Vec<&str> {
    let mut ids: Vec<&str> = rules
        .as_array()
        .into_iter()
        .flatten()
        .filter_map(|rule| rule["id"].as_str())
        .collect();
    ids.sort_by(|a, b| js_cmp(a, b));
    ids
}

/// Evaluates one version on two days against two snapshots and says what changed the decision.
pub fn decision_diff(options: &DecisionDiffOptions) -> Result<Value, EbbError> {
    let (from_day, to_day) = (options.from, options.to);
    for day in [from_day, to_day] {
        if parse_day(day).is_none() {
            return Err(EbbError::new(
                EbbErrorCode::InvalidDate,
                format!("\"{day}\" is not a date (YYYY-MM-DD)."),
            ));
        }
    }
    let missing_snapshot = |value: &Value| value.is_null() || value == "";
    if missing_snapshot(options.from_snapshot) || missing_snapshot(options.to_snapshot) {
        return Err(EbbError::new(
            EbbErrorCode::DataUnavailable,
            "decisionDiff() needs both snapshots.from and snapshots.to.",
        ));
    }
    let version = version_for_check(options.purl, options.version)?
        .filter(|version| !version.is_empty())
        .ok_or_else(|| {
            EbbError::new(
                EbbErrorCode::InvalidVersion,
                format!("Version is required for \"{}\".", options.purl),
            )
        })?;
    let normalised = resolve_version_for_check(options.purl, &version)?;
    let purl = if options.purl.to_lowercase().starts_with("pkg:") {
        options.purl.to_owned()
    } else {
        format!("pkg:generic/{}", options.purl)
    };
    let id = purl_identity(&normalize_purl(&purl)?)?;
    let mut identities = vec![id.clone()];
    identities.extend(registered_rule_alias(&id).map(str::to_owned));
    let (requested, context) = normalize_support_context(options.purl, options.context)?;
    let from = load_snapshot(options.from_snapshot, &identities, options.cache_directory)?;
    let to = load_snapshot(options.to_snapshot, &identities, options.cache_directory)?;

    let evaluate = |date: &str, side: &str, snapshot: &Snapshot| -> Result<Value, EbbError> {
        let result = as_of(date, Some(snapshot.rules.clone()))?.check(&id, &version)?;
        let covered = !snapshot.rules.is_empty();
        let matches = list(&result, "matches");
        let decisive = matches.iter().find(|found| !found["date"].is_null());
        let month = decisive.is_some_and(|found| {
            snapshot
                .raw
                .iter()
                .find(|rule| rule["id"] == found["ruleId"])
                .is_some_and(|rule| rule.get("endOfLifeMonth").is_some())
        });
        let mut sources: IndexMap<&str, &Value> = IndexMap::new();
        for source in matches.iter().flat_map(|found| list(found, "sources")) {
            sources.insert(source["url"].as_str().unwrap_or_default(), &source["title"]);
        }
        let sources: Vec<Value> = sources
            .into_iter()
            .map(|(url, title)| json!({ "url": url, "title": title }))
            .collect();
        let mut evaluation = json!({
            "date": date,
            "snapshot": side,
            "coverage": if covered { "covered" } else { "none" },
            "outcome": if covered { result["status"].clone() } else { "unknown".into() },
            "deadline": decisive.map(|found| found["date"].clone()),
            "precision": decisive.map(|_| if month { "month" } else { "day" }),
            "ruleIds": matches.iter().map(|found| found["ruleId"].clone()).collect::<Vec<_>>(),
            "sources": sources,
        });
        if requested {
            let mut facts = Map::new();
            facts.insert("source".into(), snapshot.verification.into());
            facts.extend(snapshot.identity.as_object().cloned().unwrap_or_default());
            let facts = Value::Object(facts);
            let support = json!({ "claims": snapshot.claims, "fixes": snapshot.fixes });
            let key = format!("decision-diff:{}", sha256_hex(support.to_string()));
            let report = resolve_support_context(&ResolveSupportContextInput {
                purl: &id,
                version: &version,
                normalized_version: &normalised,
                as_of: Some(date),
                context: &context,
                snapshot: &facts,
                snapshot_key: &key,
                claims: &snapshot.claims,
                fixes: &snapshot.fixes,
            });
            evaluation["layers"] = list(&report, "layers")
                .iter()
                .map(|layer| json!({ "layer": layer["layer"], "status": layer["status"] }))
                .collect();
        }
        Ok(evaluation)
    };

    let evaluations = [
        ("fromDateFromData", evaluate(from_day, "from", &from)?),
        ("toDateFromData", evaluate(to_day, "from", &from)?),
        ("fromDateToData", evaluate(from_day, "to", &to)?),
        ("toDateToData", evaluate(to_day, "to", &to)?),
    ];
    let [a, b, c, d] = [0, 1, 2, 3].map(|i| decision(&evaluations[i].1));
    let time = a != b || c != d;
    let data = a != c || b != d;
    // One factor matters only at one setting of the other.
    let interaction = (a != b) != (c != d) || (a != c) != (b != d);

    let diff = diff_rules(&from.raw, &to.raw, &DiffRulesOptions::default());
    let added = sorted_ids(&diff["added"]);
    let removed = sorted_ids(&diff["removed"]);
    let changed: Vec<Value> = list(&diff, "changed")
        .iter()
        .map(|entry| json!({ "id": entry["id"], "changes": entry["changes"] }))
        .collect();
    let renamed: Vec<Value> = list(&diff, "renamed")
        .iter()
        .map(|entry| json!({ "from": entry["fromId"], "to": entry["toId"] }))
        .collect();
    let revised = !(added.is_empty() && removed.is_empty() && changed.is_empty())
        || source_urls(&evaluations[0].1) != source_urls(&evaluations[2].1)
        || source_urls(&evaluations[1].1) != source_urls(&evaluations[3].1);
    let missing = evaluations.iter().any(|(_, e)| e["coverage"] == "none");

    let effect = match (missing, time, data) {
        (true, ..) => "indeterminate",
        (_, true, true) => "combined",
        (_, true, false) => "time-only",
        (_, false, true) => "data-only",
        _ => "unchanged",
    };
    let reasons: Vec<&str> = [
        ("missing-coverage", missing),
        ("time-changes-decision", !missing && time),
        ("data-changes-decision", !missing && data),
        ("interaction", !missing && interaction),
        ("endpoints-agree", !missing && a == d && (time || data)),
        ("evidence-added", !added.is_empty()),
        ("evidence-removed", !removed.is_empty()),
        ("evidence-revised-only", !data && revised),
    ]
    .into_iter()
    .filter_map(|(reason, set)| set.then_some(reason))
    .collect();

    let describe = |i: usize| {
        let e: &Value = &evaluations[i].1;
        let outcome = e["outcome"].as_str().unwrap_or_default();
        match e["deadline"].as_str().filter(|day| !day.is_empty()) {
            Some(day) => format!("{outcome} (deadline {day})"),
            None => outcome.to_owned(),
        }
    };
    let explanation = if missing {
        "A snapshot has no evidence for this component, so no cause can be named.".to_owned()
    } else {
        format!(
            "From {from_day} to {to_day} the first snapshot goes {} → {} and the second {} → {}.",
            describe(0),
            describe(1),
            describe(2),
            describe(3)
        )
    };
    let rule_changes =
        json!({ "added": added, "removed": removed, "changed": changed, "renamed": renamed });
    let interaction = !missing && interaction;

    let mut query = json!({ "purl": id, "version": version, "from": from_day, "to": to_day });
    if requested {
        query["context"] = context.clone();
    }
    let evaluations: Map<String, Value> = evaluations
        .into_iter()
        .map(|(name, evaluation)| (name.to_owned(), evaluation))
        .collect();
    Ok(json!({
        "schemaVersion": "ebb.decision-diff.v1",
        "engine": { "version": VERSION },
        "query": query,
        "snapshots": { "from": from.identity, "to": to.identity },
        "evaluations": evaluations,
        "effect": effect,
        "interaction": interaction,
        "reasons": reasons,
        "explanation": explanation,
        "ruleChanges": rule_changes,
    }))
}

/// Concise text form shared by the CLI and MCP.
pub fn format_decision_diff_text(result: &Value) -> String {
    let query = &result["query"];
    let text = |value: &Value, key: &str| value[key].as_str().unwrap_or_default().to_owned();
    let reasons: Vec<&str> = list(result, "reasons")
        .iter()
        .filter_map(Value::as_str)
        .collect();
    let reasons = if reasons.is_empty() {
        String::new()
    } else {
        format!(" ({})", reasons.join(", "))
    };
    let mut lines = vec![
        format!(
            "ebb decision-diff {}@{}: {} → {}",
            text(query, "purl"),
            text(query, "version"),
            text(query, "from"),
            text(query, "to")
        ),
        format!("Effect: {}{reasons}", text(result, "effect")),
        text(result, "explanation"),
    ];
    for e in result["evaluations"]
        .as_object()
        .into_iter()
        .flat_map(Map::values)
    {
        let deadline = e["deadline"]
            .as_str()
            .filter(|day| !day.is_empty())
            .map_or_else(String::new, |day| format!(", deadline {day}"));
        lines.push(format!(
            "  {}  {} data  {}{deadline}",
            text(e, "date"),
            text(e, "snapshot"),
            text(e, "outcome")
        ));
    }
    lines.join("\n")
}
