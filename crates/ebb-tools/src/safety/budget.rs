//! Ported from `tools/safety/budget.ts`.

use crate::{Error, Result};
use indexmap::IndexSet;
use serde_json::{Value, json};
use velella_ebb::validate::js::locale_compare;

/// How many changes of one kind a run may publish.
pub struct Limit {
    pub count: usize,
    pub share: f64,
}

pub struct Policy {
    pub version: u32,
    pub added: Limit,
    pub changed: Limit,
    pub removed: Limit,
    pub publisher_packages: usize,
    pub event_share: f64,
    /// Rejected drafts are never published; this many do not make a healthy source unclean.
    pub failed_drafts: usize,
    pub failed_runs: u32,
    pub clean_dry_runs: u32,
}

pub const POLICY: Policy = Policy {
    version: 1,
    added: Limit {
        count: 10,
        share: 0.05,
    },
    changed: Limit {
        count: 5,
        share: 0.03,
    },
    removed: Limit {
        count: 2,
        share: 0.01,
    },
    publisher_packages: 5,
    event_share: 0.2,
    failed_drafts: 10,
    failed_runs: 3,
    clean_dry_runs: 2,
};

pub const CHANGE_KINDS: [&str; 3] = ["added", "changed", "removed"];

/// A run where nothing passed points at the source or the pipeline, not at a few drafts.
pub fn clean_batch(rejected: usize, passed: usize) -> bool {
    rejected == 0 || (rejected <= POLICY.failed_drafts && passed > 0)
}

/// The most changes of one kind for a registry of `size` rules.
pub fn limit_for(kind: &str, size: usize) -> usize {
    let limit = match kind {
        "added" => POLICY.added,
        "changed" => POLICY.changed,
        _ => POLICY.removed,
    };
    // Small registries can still make progress one rule at a time.
    limit
        .count
        .min(((size as f64 * limit.share).floor() as usize).max(1))
}

struct Item<'a> {
    id: &'a str,
    rule: Option<&'a Value>,
    claim: Option<&'a Value>,
}

fn list<'a>(value: &'a Value, key: &str) -> impl Iterator<Item = &'a Value> {
    value[key].as_array().into_iter().flatten()
}

fn item<'a>(rule: Option<&'a Value>, claim: Option<&'a Value>) -> Item<'a> {
    let id = rule
        .or(claim)
        .and_then(|v| v["id"].as_str())
        .unwrap_or_default();
    Item { id, rule, claim }
}

/// The next `limit` items by id, starting after the last published one.
fn sorted<'a>(mut items: Vec<Item<'a>>, cursor: Option<&str>, limit: usize) -> Vec<Item<'a>> {
    items.sort_by(|a, b| locale_compare(a.id, b.id));
    let start = cursor
        .and_then(|cursor| {
            items
                .iter()
                .position(|i| locale_compare(i.id, cursor).is_gt())
        })
        .unwrap_or(0);
    items.rotate_left(start);
    items.truncate(limit);
    items
}

/// The part of a diff one run may publish, and how much is carried over.
pub fn budget(diff: &Value, registry_size: usize, after: &Value) -> Value {
    let context = &diff["supportContext"];
    let added = sorted(
        list(diff, "added")
            .map(|r| item(Some(r), None))
            .chain(list(context, "added").map(|c| item(None, Some(c))))
            .collect(),
        after["added"].as_str(),
        limit_for("added", registry_size),
    );
    let changed = sorted(
        list(diff, "changed")
            .map(|r| item(Some(r), None))
            .chain(list(context, "changed").map(|c| item(None, Some(&c["after"]))))
            .collect(),
        after["changed"].as_str(),
        limit_for("changed", registry_size),
    );
    let removed = sorted(
        list(diff, "removed").map(|r| item(Some(r), None)).collect(),
        after["removed"].as_str(),
        limit_for("removed", registry_size),
    );
    let rules =
        |items: &[Item]| -> Vec<Value> { items.iter().filter_map(|i| i.rule.cloned()).collect() };
    let claims =
        |items: &[Item]| -> Vec<Value> { items.iter().filter_map(|i| i.claim.cloned()).collect() };
    let batch =
        json!({ "added": rules(&added), "changed": rules(&changed), "removed": rules(&removed) });
    let has_context = context.is_object();
    let published = |items: &[Item]| if has_context { claims(items).len() } else { 0 };
    let count = |key: &str| list(diff, key).count();
    let carried = json!({
        "added": count("added") + list(context, "added").count() - rules(&added).len() - published(&added),
        "changed": count("changed") + list(context, "changed").count() - rules(&changed).len() - published(&changed),
        "removed": count("removed") - rules(&removed).len(),
    });
    let mut out = json!({ "batch": batch });
    if has_context {
        out["supportContext"] = json!({ "added": claims(&added), "changed": claims(&changed) });
    }
    out["carried"] = carried;
    out
}

/// The candidate that fits, what it defers, and why.
pub struct Fitted<T> {
    pub candidate: T,
    pub carried: Vec<String>,
    pub reasons: Vec<String>,
}

/// Tests the actual candidate, deferring the last successful change until it fits.
pub fn fit_package_budget<T>(
    ids: &[String],
    mut promote: impl FnMut(&[String]) -> Result<T>,
    promoted: impl Fn(&T) -> &[String],
    mut package_errors: impl FnMut(&T) -> Result<Vec<String>>,
) -> Result<Fitted<T>> {
    let mut selected = ids.to_vec();
    selected.sort_by(|a, b| locale_compare(a, b));
    let mut candidate = promote(&selected)?;
    let mut carried = Vec::new();
    let mut reasons = Vec::new();
    while !promoted(&candidate).is_empty() {
        let errors = package_errors(&candidate)?;
        if errors.is_empty() {
            break;
        }
        reasons = errors;
        let published: IndexSet<&String> = promoted(&candidate).iter().collect();
        let Some(at) = selected.iter().rposition(|id| published.contains(id)) else {
            return Err(Error::new(
                "Package budget measured an unexpected promotion",
            ));
        };
        carried.insert(0, selected.remove(at));
        candidate = promote(&selected)?;
    }
    Ok(Fitted {
        candidate,
        carried,
        reasons,
    })
}
