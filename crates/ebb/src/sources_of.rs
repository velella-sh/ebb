//! Ported from `src/sources-of.ts`.

use std::collections::HashMap;
use std::sync::{Arc, LazyLock, Mutex};

use serde_json::{Map, Value};

use crate::check_core::{lock, put};
use crate::confidence::url_host;
use crate::data::bundled_data::bundled_text;
use crate::data::load::{BUNDLED_ECOSYSTEMS, get_data_loader};
use crate::errors::{EbbError, EbbErrorCode};
use crate::packed::compact_registry::decode_registry;
use crate::purl::{js_cmp, js_trim};
use crate::registry::{DEFAULT_MAX_REVIEW_AGE_DAYS, check_registry_v2, parse_day};
use crate::result::invalid_date;
use crate::rule_match::Rule;
use crate::upcoming::add_days;

fn not_found(message: String) -> EbbError {
    EbbError::new(EbbErrorCode::RuleNotFound, message)
}

fn packaged(path: &str) -> Option<Value> {
    serde_json::from_str(&bundled_text(path)?).ok()
}

/// One validated registry from the active data, else from the package. Kept for the whole process.
fn bundled_registry(ecosystem: &str) -> Option<Arc<Value>> {
    static CACHE: LazyLock<Mutex<HashMap<String, Arc<Value>>>> = LazyLock::new(Mutex::default);
    if let Some(cached) = lock(&CACHE).get(ecosystem) {
        return Some(cached.clone());
    }
    let path = format!("registry/{ecosystem}.json");
    let valid = |document: Arc<Value>| check_registry_v2(&document).ok().map(|()| document);
    let found = get_data_loader()
        .and_then(|loader| loader.read(&path))
        .ok()
        .and_then(valid)
        .or_else(|| {
            let document = decode_registry(&packaged(&path)?).ok()?;
            valid(Arc::new(document))
        })?;
    lock(&CACHE).insert(ecosystem.to_owned(), found.clone());
    Some(found)
}

fn sources_lock() -> Option<Arc<Value>> {
    static CACHE: LazyLock<Mutex<Option<Option<Arc<Value>>>>> = LazyLock::new(Mutex::default);
    let path = "registry/sources.lock.json";
    lock(&CACHE)
        .get_or_insert_with(|| {
            get_data_loader()
                .and_then(|loader| loader.read(path))
                .ok()
                .filter(|document| document.get("sources").is_some())
                .map(|document| Arc::new(document["sources"].clone()))
                .or_else(|| Some(Arc::new(packaged(path)?.get("sources")?.clone())))
        })
        .clone()
}

fn is_archive_url(url: &str) -> bool {
    url_host(url).is_some_and(|host| {
        [
            "web.archive.org",
            "archive.org",
            "archive.today",
            "archive.is",
            "archive.ph",
            "archive.vn",
            "archive.md",
        ]
        .contains(&host.as_str())
            || host.ends_with(".archive.org")
    })
}

/// The lock entry of a URL, with or without its final slash.
fn entry<'a>(lock: Option<&'a Value>, url: &str) -> Option<&'a Value> {
    let lock = lock?;
    lock.get(url)
        .or_else(|| lock.get(url.strip_suffix('/').unwrap_or(url)))
        .or_else(|| lock.get(format!("{url}/")))
}

fn source_entry(source: &Value, lock: Option<&Value>) -> Value {
    let url = source["url"].as_str().unwrap_or_default();
    let found = entry(lock, url);
    let text = |value: &Value| value.as_str().filter(|t| !t.is_empty()).map(str::to_owned);
    let health = match (source["health"].as_str(), source["status"].as_str()) {
        (Some(health), _) => health.into(),
        (None, Some(status)) => status.into(),
        _ => match (lock, found) {
            (None, _) => "ok".into(),
            (_, Some(found)) if !found["status"].is_null() => found["status"].clone(),
            (_, Some(_)) => "ok".into(),
            (_, None) => Value::from("unrecorded"),
        },
    };
    let archive = text(&source["archiveUrl"])
        .or_else(|| text(&found?["archiveUrl"]))
        .or_else(|| is_archive_url(url).then(|| url.to_owned()));
    let archived = text(&source["archivedAt"]).or_else(|| text(&found?["archivedAt"]));
    let mut out = Map::new();
    put(&mut out, "title", source.get("title").cloned());
    put(&mut out, "url", source.get("url").cloned());
    put(&mut out, "accessedAt", text(&source["accessedAt"]));
    put(&mut out, "archiveUrl", archive);
    put(&mut out, "archivedAt", archived);
    out.insert("health".to_owned(), health.clone());
    out.insert("status".to_owned(), health);
    out.into()
}

/// Options for looking up the evidence of a rule.
#[derive(Default)]
pub struct SourcesOfOptions<'a> {
    pub as_of: Option<&'a str>,
    pub rules: Option<&'a [Arc<Rule>]>,
    pub registries: Option<&'a [Value]>,
}

fn find<'a>(rules: impl IntoIterator<Item = &'a Value>, id: &str) -> Option<Value> {
    rules.into_iter().find(|rule| rule["id"] == id).cloned()
}

fn rules_of(registry: &Value) -> impl Iterator<Item = &Value> {
    registry["rules"].as_array().into_iter().flatten()
}

/// Evidence, archive URLs, health and review provenance of one rule.
pub fn sources_of(rule_id: &str, options: &SourcesOfOptions) -> Result<Value, EbbError> {
    let id = js_trim(rule_id);
    if id.is_empty() {
        return Err(not_found(format!("Invalid rule id \"{rule_id}\".")));
    }
    if let Some(as_of) = options.as_of
        && parse_day(as_of).is_none()
    {
        return Err(invalid_date(as_of));
    }
    let found = if let Some(rules) = options.rules {
        find(rules.iter().map(|rule| &rule.raw), id)
    } else if let Some(registries) = options.registries {
        find(registries.iter().flat_map(rules_of), id)
    } else {
        // An ID usually begins with its ecosystem, so look there first.
        let prefix = id.split_once('.').map_or("", |(prefix, _)| prefix);
        let hinted = BUNDLED_ECOSYSTEMS.iter().filter(|name| **name == prefix);
        hinted
            .chain(BUNDLED_ECOSYSTEMS.iter().filter(|name| **name != prefix))
            .find_map(|name| find(rules_of(&*bundled_registry(name)?), id))
    };
    let Some(rule) = found else {
        return Err(not_found(format!(
            "Rule \"{id}\" not found in registered lifecycle rules."
        )));
    };
    let provenance = &rule["provenance"];
    if let Some(as_of) = options.as_of
        && provenance["observedAt"]
            .as_str()
            .is_some_and(|observed| js_cmp(observed, as_of).is_gt())
    {
        return Err(not_found(format!("Rule \"{id}\" not found as of {as_of}.")));
    }
    let lock = sources_lock();
    let sources: Vec<Value> = rule["sources"]
        .as_array()
        .into_iter()
        .flatten()
        .map(|source| source_entry(source, lock.as_deref()))
        .collect();
    let ecosystem = rule["ecosystem"].as_str().unwrap_or_default();
    let custom = options
        .registries
        .into_iter()
        .flatten()
        .find(|registry| registry["ecosystem"] == ecosystem);
    let bundled = custom
        .is_none()
        .then(|| bundled_registry(ecosystem))
        .flatten();
    let review_days = custom
        .or(bundled.as_deref())
        .and_then(|registry| registry["freshness"]["maxReviewAgeDays"].as_i64())
        .unwrap_or(DEFAULT_MAX_REVIEW_AGE_DAYS);

    let mut out = Map::new();
    out.insert("ruleId".to_owned(), rule["id"].clone());
    for key in ["ecosystem", "purl", "event", "title", "summary", "severity"] {
        put(&mut out, key, rule.get(key).cloned());
    }
    for (key, fallback) in [
        ("reviewer", "unknown"),
        ("reviewedAt", ""),
        ("observedAt", ""),
    ] {
        let value = match &provenance[key] {
            Value::Null => fallback.into(),
            value => value.clone(),
        };
        out.insert(key.to_owned(), value);
    }
    out.insert("sources".to_owned(), sources.into());
    let text = |value: &Value| value.as_str().filter(|t| !t.is_empty()).map(str::to_owned);
    put(&mut out, "singleSource", rule.get("singleSource").cloned());
    put(&mut out, "deadline", text(&rule["deadline"]));
    put(&mut out, "replacement", text(&rule["replacement"]));
    put(&mut out, "provenance", rule.get("provenance").cloned());
    let reviewed = provenance["reviewedAt"]
        .as_str()
        .filter(|day| parse_day(day).is_some());
    if let Some(reviewed) = reviewed {
        let due = add_days(reviewed, review_days as f64)?;
        out.insert("reviewDue".to_owned(), due.into());
    }
    put(&mut out, "checks", provenance.get("checks").cloned());
    put(&mut out, "method", text(&provenance["method"]));
    let reviewers = provenance
        .get("reviewers")
        .cloned()
        .or_else(|| text(&provenance["reviewer"]).map(|reviewer| Value::from(vec![reviewer])));
    put(&mut out, "reviewers", reviewers);
    put(&mut out, "importer", text(&provenance["importer"]));
    put(
        &mut out,
        "importerVersion",
        text(&provenance["importerVersion"]),
    );
    Ok(out.into())
}
