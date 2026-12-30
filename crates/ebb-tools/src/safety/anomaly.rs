//! Ported from `tools/safety/anomaly.ts`.

use super::budget::POLICY;
use crate::importers::diff::{fingerprint, support_context_claim_signature};
use crate::js::{self, re};
use crate::recording::sha256;
use crate::{Error, Result};
use indexmap::{IndexMap, IndexSet};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use velella_ebb::validate::js::{locale_compare, url};

fn text<'a>(value: &'a Value, key: &str) -> &'a str {
    value[key].as_str().unwrap_or_default()
}

fn list<'a>(value: &'a Value, key: &str) -> impl Iterator<Item = &'a Value> {
    value[key].as_array().into_iter().flatten()
}

/// Items by change signature, keyed by rule or claim id.
pub type Items = IndexMap<String, String>;

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct Pending {
    pub hash: String,
    pub confirmed: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub items: Option<Items>,
}

/// Drafts, claims, or a readable source that currently states nothing.
pub fn has_content(drafts: &Value) -> bool {
    list(drafts, "rules").next().is_some()
        || list(&drafts["supportContext"], "claims").next().is_some()
}

fn pairs<'a>(
    entries: impl Iterator<Item = &'a Value>,
    value: impl Fn(&Value) -> String,
) -> Vec<(&'a str, String)> {
    let mut pairs: Vec<(&str, String)> = entries.map(|e| (text(e, "id"), value(e))).collect();
    pairs.sort_by(|(a, _), (b, _)| locale_compare(a, b));
    pairs
}

/// One hash of everything a run read from a source.
pub fn source_hash(drafts: &Value, source: Option<&str>) -> String {
    let mut purls: Vec<&str> = list(drafts, "observedPurls")
        .filter_map(Value::as_str)
        .collect();
    purls.sort_by(|a, b| js::cmp(a, b));
    let mut parts = vec![
        json!(source),
        drafts["importer"].clone(),
        drafts["ecosystem"].clone(),
        json!(purls),
        json!(pairs(list(drafts, "rules"), fingerprint)),
    ];
    if drafts.get("supportContext").is_some_and(|c| !c.is_null()) {
        parts.push(json!(pairs(
            list(&drafts["supportContext"], "claims"),
            support_context_claim_signature
        )));
    }
    sha256(velella_ebb::validate::js::stringify(&Value::Array(parts), 0).as_bytes())
}

/// The fingerprint without a pin: a source pinned to the vendor's latest commit is the same claim.
fn unpinned(rule: &Value) -> String {
    let mut rule = rule.clone();
    for source in rule["sources"].as_array_mut().into_iter().flatten() {
        if let Some(source) = source.as_object_mut() {
            source.shift_remove("archiveUrl");
            source.shift_remove("archivedAt");
            if let Some(Value::String(url)) = source.get_mut("url") {
                *url = re!(r"/[a-f0-9]{40}/").replacen(url, 1, "/").into_owned();
            }
        }
    }
    fingerprint(&rule)
}

/// One signature per proposed change, so a moving source can confirm the changes that stayed.
pub fn change_signatures(drafts: &Value, diff: &Value) -> Items {
    let proposed: IndexMap<&str, &Value> =
        list(drafts, "rules").map(|r| (text(r, "id"), r)).collect();
    let mut signatures = Items::new();
    for entry in list(diff, "added").chain(list(diff, "changed")) {
        let id = text(entry, "id");
        if let Some(rule) = proposed.get(id) {
            signatures.insert(id.to_owned(), unpinned(rule));
        }
    }
    for entry in list(diff, "removed") {
        signatures.insert(text(entry, "id").to_owned(), "removed".to_owned());
    }
    let context = &diff["supportContext"];
    let claims = list(context, "added").chain(list(context, "changed").map(|c| &c["after"]));
    for claim in claims {
        signatures.insert(
            text(claim, "id").to_owned(),
            support_context_claim_signature(claim),
        );
    }
    signatures
}

fn event_shares<'a>(rules: impl Iterator<Item = &'a Value>) -> IndexMap<&'a str, f64> {
    let mut counts: IndexMap<&str, f64> = IndexMap::new();
    let mut total = 0.0;
    for rule in rules {
        *counts.entry(text(rule, "event")).or_default() += 1.0;
        total += 1.0;
    }
    counts.values_mut().for_each(|count| *count /= total);
    counts
}

/// Why a run's changes look wrong: an empty source, a publisher spike, or shifted event shares.
pub fn detect_anomalies(
    drafts: Option<&Value>,
    diff: Option<&Value>,
    rules: &[Value],
) -> Result<Vec<String>> {
    let failed = || Ok(vec!["empty or failed source".to_owned()]);
    let (Some(drafts), Some(diff)) = (drafts, diff) else {
        return failed();
    };
    let rows = drafts["sourceRows"].as_f64().unwrap_or(0.0);
    if !has_content(drafts) && (rows == 0.0 || list(diff, "removed").next().is_some()) {
        return failed();
    }
    let replacements: IndexMap<&str, &Value> =
        list(drafts, "rules").map(|r| (text(r, "id"), r)).collect();
    let rewritten: Vec<&Value> = list(diff, "changed")
        .filter_map(|c| replacements.get(text(c, "id")).copied())
        .collect();
    let added: Vec<&Value> = list(diff, "added").collect();
    let changed: Vec<&Value> = added
        .iter()
        .chain(&rewritten)
        .copied()
        .chain(list(diff, "removed"))
        .collect();
    if changed.is_empty() {
        return Ok(Vec::new());
    }
    let mut by_publisher: IndexMap<String, IndexSet<&str>> = IndexMap::new();
    for rule in changed {
        // Publisher URLs keep package namespaces, unlike a shared registry hostname.
        let purl = text(rule, "purl");
        let path = re!(r"^pkg:[^/]+/").replacen(purl, 1, "").into_owned();
        let mut publisher = path
            .rsplit_once('/')
            .map_or("", |(head, _)| head)
            .to_owned();
        if publisher.is_empty() {
            publisher = match list(rule, "sources").next() {
                Some(source) => {
                    let parsed =
                        url(text(source, "url")).ok_or_else(|| Error::new("Invalid URL"))?;
                    parsed.host.split(':').next().unwrap_or_default().to_owned()
                }
                None => purl.to_owned(),
            };
        }
        by_publisher.entry(publisher).or_default().insert(purl);
    }
    let mut before: IndexMap<&str, &Value> = rules.iter().map(|r| (text(r, "id"), r)).collect();
    for rule in list(diff, "removed") {
        before.shift_remove(text(rule, "id"));
    }
    for rule in added.iter().chain(&rewritten) {
        before.insert(text(rule, "id"), rule);
    }
    let old = event_shares(rules.iter());
    let next = event_shares(before.values().copied());
    let events: IndexSet<&str> = old.keys().chain(next.keys()).copied().collect();
    let share =
        |shares: &IndexMap<&str, f64>, event: &str| shares.get(event).copied().unwrap_or(0.0);
    let mut reasons: Vec<String> = by_publisher
        .iter()
        .filter(|(_, packages)| packages.len() > POLICY.publisher_packages)
        .map(|(publisher, _)| format!("publisher spike: {publisher}"))
        .chain(
            events
                .iter()
                .filter(|e| (share(&old, e) - share(&next, e)).abs() > POLICY.event_share)
                .map(|e| format!("event share shifted: {e}")),
        )
        .collect();
    reasons.sort_by(|a, b| js::cmp(a, b));
    Ok(reasons)
}

/// What to do with a run's changes, and what to remember for the next run.
#[derive(Debug, Serialize)]
pub struct Quarantine {
    pub events: Vec<&'static str>,
    pub allow: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub only: Option<IndexSet<String>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub pending: Option<Pending>,
}

/// Holds anomalous changes until a second run reads the same.
pub fn quarantine(
    prior: Option<&Pending>,
    hash: Option<&str>,
    reasons: &[String],
    carried: bool,
    items: Items,
) -> Quarantine {
    let hash = hash.filter(|h| !h.is_empty());
    let mut events = Vec::new();
    let decision = |events, allow, only, pending| Quarantine {
        events,
        allow,
        only,
        pending,
    };
    let pending = |confirmed, items| {
        hash.map(|hash| Pending {
            hash: hash.to_owned(),
            confirmed,
            items: Some(items),
        })
    };
    if let (Some(hash), Some(prior)) = (hash, prior)
        && prior.hash != hash
        && !reasons.is_empty()
    {
        // The source moved on, but what two runs read identically is still confirmed.
        let only: IndexSet<String> = items
            .iter()
            .filter(|(id, value)| prior.items.as_ref().and_then(|p| p.get(*id)) == Some(value))
            .map(|(id, _)| id.clone())
            .collect();
        if !only.is_empty() {
            events.push("confirmed");
            if only.len() < items.len() {
                events.push("held");
            }
            return decision(events, true, Some(only), pending(false, items));
        }
    }
    if prior.is_some_and(|prior| Some(prior.hash.as_str()) != hash) {
        events.push("dropped");
    }
    // An empty or failed source can never confirm removals, even on consecutive runs.
    if hash.is_none() {
        events.push("held");
        return decision(events, false, None, None);
    }
    if let Some(prior) = prior
        && Some(prior.hash.as_str()) == hash
    {
        if !prior.confirmed {
            events.push("confirmed");
        }
        let kept = carried.then(|| pending(true, items)).flatten();
        return decision(events, true, None, kept);
    }
    if !reasons.is_empty() {
        events.push("held");
        return decision(events, false, None, pending(false, items));
    }
    decision(events, true, None, None)
}
