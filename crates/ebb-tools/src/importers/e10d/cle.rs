//! Ported from `cle.ts`, `cle-parse.ts` and the schema check `cleValidator` of `tools/static-api/cle.ts`.

use super::{drafted, is_iso, list, read_json, text};
use crate::importers::{Context, FetchOptions, Importer, Output, Redirect, fetch_json, iso_date};
use crate::js::{self, re};
use crate::{Error, Result};
use indexmap::{IndexMap, IndexSet};
use serde_json::{Value, json};
use std::path::{Path, PathBuf};
use velella_ebb::export::cle::CLE_SCHEMA;
use velella_ebb::purl::{parse_purl, purl_identity};
use velella_ebb::registry::registry_v2_issues;
use velella_ebb::validate::js::{locale_compare, url};
use velella_ebb::validate::schema::{SchemaError, validate_schema};

const SCHEMA_PATH: &str = "schemas/vendor/cle-1.0.0.schema.json";
const FEEDS_PATH: &str = "tools/importers/cle-feeds.json";
// Apache Trusted Releases still writes this identifier from the published prose.
const PROSE_SCHEMA: &str = "https://ecma-tc54.github.io/ECMA-428/cle.v1.0.0.schema.json";
const APACHE_ORIGIN: &str = "https://release-catalog.apache.org";

/// CLE timestamps are required to be UTC.
fn format(name: &str, value: &str) -> bool {
    match name {
        "uri" | "iri" => url(value).is_some(),
        "date-time" => {
            let time = re!(r"^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z$");
            let part = |at: usize| value[at..at + 2].parse::<u8>().unwrap_or(u8::MAX);
            js::test(time, value)
                && is_iso(&value[..10])
                && part(11) < 24
                && part(14) < 60
                && part(17) < 60
        }
        _ => true,
    }
}

/// The unmodified TC54 schema, read from the repository at `root`.
pub struct CleValidator(Value);

impl CleValidator {
    pub fn load(root: &Path) -> Result<Self> {
        Ok(Self(read_json(&root.join(SCHEMA_PATH))?))
    }

    /// Every problem of a CLE document; none means valid.
    pub fn errors(&self, document: &Value) -> Vec<SchemaError> {
        validate_schema(&self.0, document, format)
    }
}

fn normalize_apache_releases(mut body: Value, origin: &str) -> Value {
    if origin == APACHE_ORIGIN
        && body["$schema"] == PROSE_SCHEMA
        && let Some(events) = body.get_mut("events").and_then(Value::as_array_mut)
    {
        // ATR attaches artifact references to released events in its older schema. Those events
        // never draft a rule. The rest of the response is checked against the unmodified TC54 schema.
        for event in events {
            if event["type"] == "released"
                && let Some(fields) = event.as_object_mut()
            {
                fields.shift_remove("references");
            }
        }
    }
    body
}

/// `new URL(next, base).href` for an `https` base.
fn resolve(next: &str, base: &str) -> Option<String> {
    let absolute = next
        .split_once(':')
        .is_some_and(|(scheme, _)| !scheme.contains(['/', '?', '#']));
    if absolute {
        return url(next).map(|parsed| parsed.href());
    }
    let base = url(base)?;
    let origin = format!("{}//{}", base.protocol, base.host);
    let joined = match next.chars().next() {
        None => format!("{origin}{}{}", base.path, base.query),
        Some('/') if next.starts_with("//") => format!("{}{next}", base.protocol),
        Some('/') => format!("{origin}{next}"),
        Some('?') => format!("{origin}{}{next}", base.path),
        Some('#') => format!("{origin}{}{}{next}", base.path, base.query),
        Some(_) => {
            let folder = &base.path[..base.path.rfind('/').map_or(0, |slash| slash + 1)];
            format!("{origin}{folder}{next}")
        }
    };
    url(&joined).map(|parsed| parsed.href())
}

fn number(value: &Value) -> Option<i64> {
    value.as_i64().or_else(|| value.as_f64().map(|n| n as i64))
}

/// The draft rules of one publisher's paged CLE feed.
pub fn read_cle_feed(
    feed: &Value,
    ecosystem: &str,
    validator: &CleValidator,
    context: &dyn Context,
) -> Result<(Vec<Value>, Vec<String>)> {
    let invalid = || Error::new("Invalid URL");
    let feed_url = url(text(feed, "url")).ok_or_else(invalid)?;
    let origin = format!("{}//{}", feed_url.protocol, feed_url.host);
    let feed_purl = text(feed, "purl");
    let owner = text(feed, "owner");
    let distribution = text(feed, "distribution");
    let mut pages = IndexSet::new();
    let mut events: IndexMap<i64, (Value, String, String)> = IndexMap::new();
    let mut policies = IndexSet::new();
    let mut next = Some(text(feed, "url").to_owned());
    let mut minimum = 0;
    while let Some(page) = next.take() {
        let parsed = url(&page).ok_or_else(invalid)?;
        if parsed.protocol != "https:"
            || format!("{}//{}", parsed.protocol, parsed.host) != origin
            || !parsed.username.is_empty()
            || !parsed.password.is_empty()
            || !parsed.fragment.is_empty()
        {
            return Err(Error(format!(
                "CLE page must stay on the feed's HTTPS origin: {page}"
            )));
        }
        if pages.contains(&page) || pages.len() >= 100 {
            return Err(Error(format!(
                "CLE pagination repeated a page or exceeded 100 pages: {page}"
            )));
        }
        let options = FetchOptions {
            redirect: Some(Redirect::Error),
            ..FetchOptions::default()
        };
        let body = normalize_apache_releases(fetch_json(context, &page, &options)?, &origin);
        let errors = validator.errors(&body);
        let schema = text(&body, "$schema");
        if !errors.is_empty() || (schema != CLE_SCHEMA && schema != PROSE_SCHEMA) {
            let errors: Vec<Value> = errors
                .into_iter()
                .map(|error| {
                    json!({
                        "instancePath": error.instance_path,
                        "keyword": error.keyword,
                        "params": error.params,
                        "message": error.message,
                    })
                })
                .collect();
            let errors = if errors.is_empty() {
                "null".to_owned()
            } else {
                serde_json::to_string(&errors)?
            };
            return Err(Error(format!(
                "Invalid CLE 1.0.0 document at {page}: {errors}"
            )));
        }
        let identifiers: Vec<&str> = match body["identifier"].as_str() {
            Some(identifier) => vec![identifier],
            None => list(&body, "identifier")
                .iter()
                .filter_map(Value::as_str)
                .collect(),
        };
        if !identifiers.contains(&feed_purl) || identifiers.iter().any(|id| !id.starts_with("pkg:"))
        {
            return Err(Error(format!(
                "CLE page does not identify {feed_purl}: {page}"
            )));
        }
        pages.insert(page.clone());
        for support in list(&body["definitions"], "support") {
            policies.insert(text(support, "id").to_owned());
        }
        let mut previous = i64::MAX;
        let page_events = list(&body, "events");
        for (index, event) in page_events.iter().enumerate() {
            let id = number(&event["id"]).unwrap_or_default();
            if id >= previous || id <= minimum || events.contains_key(&id) {
                return Err(Error(format!(
                    "CLE event IDs are out of sequence at {page}"
                )));
            }
            let pointer = format!("/events/{index}/effective");
            events.insert(id, (event.clone(), page.clone(), pointer));
            previous = id;
        }
        minimum = page_events
            .first()
            .and_then(|event| number(&event["id"]))
            .ok_or_else(|| Error(format!("CLE page has no events: {page}")))?;
        let following = text(&body, "next");
        if !following.is_empty() {
            next = Some(resolve(following, &page).ok_or_else(invalid)?);
        }
    }

    let mut notes = Vec::new();
    let mut rules = Vec::new();
    let mut withdrawn = IndexSet::new();
    // Newest-first processing also handles withdrawal of a withdrawal.
    events.sort_by(|a, _, b, _| b.cmp(a));
    for (id, (event, ..)) in &events {
        if event["type"] == "withdrawn"
            && let Some(target) = number(&event["eventId"])
            && target < *id
            && !withdrawn.contains(id)
        {
            withdrawn.insert(target);
        }
    }
    let accessed = iso_date(context.now());
    let purl = purl_identity(feed_purl).map_err(|error| Error(error.to_string()))?;
    let name = parse_purl(&purl)
        .map_err(|error| Error(error.to_string()))?
        .name;
    for (id, (event, page, pointer)) in &events {
        if withdrawn.contains(id) {
            notes.push(format!("Event {id}: withdrawn by the publisher."));
            continue;
        }
        let kind_text = text(event, "type");
        let support = text(event, "supportId");
        let deadline = js::prefix(text(event, "effective"), 10);
        let future = deadline > accessed.as_str();
        let kind = match kind_text {
            "endOfLife" if future => Some("scheduled-end-of-life"),
            "endOfLife" => Some("end-of-life"),
            "endOfSupport" if !support.is_empty() && policies.contains(support) && !future => {
                Some("end-of-support")
            }
            "endOfDistribution" if !distribution.is_empty() && !future => Some("removed"),
            _ => None,
        };
        let mut ranges: Vec<&str> = list(event, "versions")
            .iter()
            .map(|version| text(version, "range"))
            .collect();
        let Some(kind) = kind.filter(|_| !ranges.is_empty()) else {
            notes.push(format!(
                "Event {id}: {kind_text} has no supported Ebb projection in this feed."
            ));
            continue;
        };
        // Per-range IDs stay unchanged when another range is added or reordered upstream.
        ranges.sort_by(|a, b| locale_compare(a, b));
        for range in ranges {
            let digest = crate::recording::sha256(range.as_bytes());
            let summary = if kind == "removed" {
                format!(
                    "{owner} removed this release from {distribution}. Archived copies can remain available."
                )
            } else {
                let program = if support.is_empty() {
                    String::new()
                } else {
                    format!(" for {support}")
                };
                format!("{owner} reports {kind_text}{program} on {deadline}.")
            };
            let mut rule = json!({
                "id": format!("{ecosystem}.cle.{name}.{id}.{}", &digest[..16]),
                "ecosystem": ecosystem,
                "purl": purl,
                "vers": range,
                "event": kind,
                "title": format!("{name}: {kind_text} on {deadline}"),
                "summary": summary,
                "severity": if future { "low" } else { "medium" },
                "deadline": deadline,
            });
            if kind == "removed" {
                rule["x-cle"] = json!({ "distributionChannel": distribution });
            }
            if kind_text == "endOfLife" {
                rule["x-cle"] = json!({ "terminal": true });
            }
            rule["sources"] = json!([{
                "title": format!("{owner} CLE"),
                "url": page,
                "pointer": pointer,
                "accessedAt": accessed,
            }]);
            let mut stamped = rule.clone();
            stamped["provenance"] = json!({
                "observedAt": accessed,
                "reviewedAt": accessed,
                "reviewer": "ebb-importer",
                "method": "upstream",
            });
            let issues = registry_v2_issues(&json!({
                "schemaVersion": "ebb.registry.v2",
                "ecosystem": ecosystem,
                "rules": [stamped],
            }));
            if issues.is_empty() {
                rules.push(rule);
            } else {
                notes.push(format!(
                    "Event {id}: {range} skipped ({}).",
                    issues.join(", ")
                ));
            }
        }
    }
    Ok((rules, notes))
}

pub struct Cle {
    root: PathBuf,
}

impl Cle {
    pub fn new(root: &Path) -> Self {
        Self {
            root: root.to_owned(),
        }
    }
}

impl Importer for Cle {
    fn id(&self) -> &str {
        "cle"
    }
    fn ecosystem(&self) -> &str {
        "java"
    }
    fn provenance_method(&self) -> &str {
        "upstream"
    }
    fn description(&self) -> &str {
        "Official Apache project lifecycle documents from the Apache Release Catalog."
    }
    fn import(&self, context: &dyn Context) -> Result<Output> {
        let feeds = read_json(&self.root.join(FEEDS_PATH))?;
        let validator = CleValidator::load(&self.root)?;
        let mut rules = Vec::new();
        let mut notes = Vec::new();
        for feed in feeds.as_array().into_iter().flatten() {
            let (drafts, skipped) = read_cle_feed(feed, self.ecosystem(), &validator, context)?;
            rules.extend(drafts);
            notes.extend(skipped);
        }
        Ok(drafted(rules, notes))
    }
}
