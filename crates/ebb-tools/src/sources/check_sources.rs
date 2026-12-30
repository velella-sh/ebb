//! Ported from `tools/sources/check-sources.ts`: checks that the evidence behind every lifecycle
//! rule is still reachable and has not moved. It never edits rules.

use super::source_date::contains_date;
use crate::http::{Network, Request, Wire};
use crate::js::{self, re};
use crate::recording::sha256;
use crate::vendor_drift::content::content_fingerprint;
use crate::{Error, Result, output};
use chrono::{DateTime, SecondsFormat, Utc};
use indexmap::{IndexMap, IndexSet};
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value, json};
use std::collections::HashMap;
use std::path::Path;
use std::process::Command;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::{Condvar, Mutex, MutexGuard};
use std::time::Duration;
use velella_ebb::registry::{
    DEFAULT_MAX_REVIEW_AGE_DAYS, REGISTRY_V2_SCHEMA_VERSION, validate_registry_v2,
};
use velella_ebb::validate::js::{Url, locale_compare, url};

pub const SOURCE_CHECK_SCHEMA: &str = "ebb.source-check.v1";
pub const SOURCE_LOCK_SCHEMA: &str = "ebb.source-lock.v1";

/// What one request to a source showed.
#[derive(Clone, Debug, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct SourceObservation {
    /// HTTP status of the final response, or `None` when the request failed.
    pub status: Option<u16>,
    pub final_url: Option<String>,
    pub title: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub redirected: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub content_snippet: Option<String>,
}

impl SourceObservation {
    fn success(&self) -> bool {
        matches!(self.status, Some(200..300))
            && self.final_url.as_deref().is_some_and(|u| !u.is_empty())
    }

    fn snippet(&self) -> Option<&str> {
        self.content_snippet.as_deref().filter(|s| !s.is_empty())
    }
}

fn text<'a>(value: &'a Value, key: &str) -> &'a str {
    value[key].as_str().unwrap_or_default()
}

fn list<'a>(value: &'a Value, key: &str) -> &'a [Value] {
    value[key].as_array().map_or(&[], Vec::as_slice)
}

fn title_of(body: &str) -> Option<String> {
    let found = js::first(re!(r"<title[^>]*>([\s\S]*?)</title>", "i"), body)?;
    Some(js::trim(&js::squash_space(js::group(&found, 1))).to_owned())
}

fn normalize_text(value: Option<&str>) -> String {
    js::trim(&js::squash_space(value.unwrap_or_default())).to_owned()
}

fn href(url: &Url) -> String {
    let mut out = url.protocol.clone();
    if !url.host.is_empty() || url.protocol == "file:" {
        out += "//";
        if !url.username.is_empty() || !url.password.is_empty() {
            out += &url.username;
            if !url.password.is_empty() {
                out += ":";
                out += &url.password;
            }
            out += "@";
        }
        out += &url.host;
    }
    out + &url.path + &url.query
}

fn parse_url(value: &str) -> Result<Url> {
    url(value).ok_or_else(|| Error::new("Invalid URL"))
}

fn hostname(url: &Url) -> &str {
    url.host
        .rsplit_once(':')
        .map_or(url.host.as_str(), |(name, port)| {
            if port.bytes().all(|b| b.is_ascii_digit()) {
                name
            } else {
                &url.host
            }
        })
}

/// The address without its fragment or a final slash.
fn normalize_url(value: &str) -> Result<String> {
    let text = href(&parse_url(value)?);
    Ok(text.strip_suffix('/').unwrap_or(&text).to_owned())
}

/// Whether a response is a site's bot-block page rather than the source.
pub fn is_bot_challenge(observation: &SourceObservation) -> bool {
    let Some(status) = observation.status else {
        return false;
    };
    let title = observation.title.as_deref().unwrap_or_default();
    // Fastly serves this challenge page with a 200 status.
    if js::test(re!(r"^client challenge$", "i"), title) {
        return true;
    }
    [403, 429, 503].contains(&status)
        && js::test(
            re!(
                r"just a moment|attention required|access denied|verify you are human|are you a robot|security check|oracle export error|technical difficulties",
                "i"
            ),
            title,
        )
}

/// Limits concurrent outgoing requests per host.
pub struct HostRateLimiter {
    active: Mutex<HashMap<String, usize>>,
    released: Condvar,
    pub max_per_host: usize,
}

impl Default for HostRateLimiter {
    fn default() -> Self {
        Self::new(2)
    }
}

/// Held while a request to one host is in flight.
pub struct HostSlot<'a> {
    limiter: &'a HostRateLimiter,
    host: String,
}

impl HostRateLimiter {
    pub fn new(max_per_host: usize) -> Self {
        Self {
            active: Mutex::default(),
            released: Condvar::new(),
            max_per_host,
        }
    }

    fn active(&self) -> MutexGuard<'_, HashMap<String, usize>> {
        self.active.lock().unwrap_or_else(|p| p.into_inner())
    }

    /// Blocks until the host of `address` has a free slot.
    pub fn acquire(&self, address: &str) -> HostSlot<'_> {
        let host = url(address).map_or_else(|| "unknown".to_owned(), |u| hostname(&u).to_owned());
        let mut active = self.active();
        while active.get(&host).copied().unwrap_or(0) >= self.max_per_host {
            active = self
                .released
                .wait(active)
                .unwrap_or_else(|p| p.into_inner());
        }
        *active.entry(host.clone()).or_default() += 1;
        HostSlot {
            limiter: self,
            host,
        }
    }
}

impl Drop for HostSlot<'_> {
    fn drop(&mut self) {
        if let Some(count) = self.limiter.active().get_mut(&self.host) {
            *count = count.saturating_sub(1);
        }
        self.limiter.released.notify_all();
    }
}

/// Evaluates an RFC 6901 JSON pointer; `None` where nothing is there.
pub fn evaluate_json_pointer<'a>(document: &'a Value, pointer: &str) -> Result<Option<&'a Value>> {
    let Some(path) = pointer.strip_prefix('/') else {
        return Err(Error(format!(
            "Invalid JSON pointer \"{pointer}\": must start with \"/\""
        )));
    };
    let mut current = document;
    for part in path.split('/') {
        let part = part.replace("~1", "/").replace("~0", "~");
        let next = match current {
            Value::Array(items) => {
                // `Number(part)`: empty text is zero.
                let trimmed = js::trim(&part);
                let index = if trimmed.is_empty() {
                    Some(0.0)
                } else {
                    trimmed.parse::<f64>().ok()
                };
                index
                    .filter(|i| i.fract() == 0.0 && *i >= 0.0)
                    .and_then(|i| items.get(i as usize))
            }
            Value::Object(fields) => fields.get(&part),
            _ => None,
        };
        let Some(next) = next else {
            return Ok(None);
        };
        current = next;
    }
    Ok(Some(current))
}

fn date_matches(expected: &str, actual: &str) -> bool {
    if expected == actual {
        return true;
    }
    // UTC timestamps compare at the day precision of the registry and the CLE importer.
    if js::test(
        re!(r"^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d+)?Z$"),
        actual,
    ) {
        return expected == &actual[..10];
    }
    // "2027-10" matches "2027-10-31".
    js::test(re!(r"^\d{4}-\d{2}$"), actual) && expected.starts_with(&format!("{actual}-"))
}

/// `String(value)`.
fn show(value: &Value) -> String {
    match value {
        Value::String(text) => text.clone(),
        Value::Array(items) => items
            .iter()
            .map(|item| {
                if item.is_null() {
                    String::new()
                } else {
                    show(item)
                }
            })
            .collect::<Vec<_>>()
            .join(","),
        Value::Object(_) => "[object Object]".to_owned(),
        other => velella_ebb::validate::js::stringify(other, 0),
    }
}

fn in_batches<T: Sync, R: Send>(items: &[T], size: usize, work: impl Fn(&T) -> R + Sync) -> Vec<R> {
    let next = AtomicUsize::new(0);
    let results = Mutex::new(Vec::with_capacity(items.len()));
    std::thread::scope(|scope| {
        for _ in 0..size.min(items.len()).max(1) {
            scope.spawn(|| {
                while let Some((index, item)) = {
                    let index = next.fetch_add(1, Ordering::Relaxed);
                    items.get(index).map(|item| (index, item))
                } {
                    let result = work(item);
                    results
                        .lock()
                        .unwrap_or_else(|p| p.into_inner())
                        .push((index, result));
                }
            });
        }
    });
    let mut results = results.into_inner().unwrap_or_else(|p| p.into_inner());
    results.sort_by_key(|(index, _)| *index);
    results.into_iter().map(|(_, result)| result).collect()
}

/// The version numbers a rule's range names, which its source should mention.
pub fn extract_rule_version_tokens(rule: &Value) -> Vec<String> {
    let mut tokens = IndexSet::new();
    for found in js::matches(re!(r"\b\d+(?:\.\d+)+\b"), text(rule, "vers")) {
        let token = js::group(&found, 0);
        tokens.insert(token.to_owned());
        let major = token.split('.').next().unwrap_or_default();
        if major.parse::<f64>().is_ok_and(|m| m >= 10.0) {
            tokens.insert(major.to_owned());
        }
    }
    tokens.into_iter().collect()
}

/// One registry by its file name.
#[derive(Clone, Debug, Deserialize)]
pub struct NamedRegistry {
    pub name: String,
    pub registry: Value,
}

pub type Observations = IndexMap<String, SourceObservation>;

fn source_of<'a>(rule: &'a Value, address: &str) -> Option<&'a Value> {
    list(rule, "sources").iter().find(|s| s["url"] == address)
}

/// Checks a page's content against a rule's pointer or deadline, pushing what failed.
fn check_dates(
    address: &str,
    rule: &Value,
    content: &str,
    missing: &mut Vec<Value>,
    changed: &mut Vec<Value>,
    matched: Option<&mut Vec<Value>>,
) -> Result<bool> {
    let id = &rule["id"];
    let deadline = rule["deadline"].as_str();
    let pointer = source_of(rule, address)
        .and_then(|s| s["pointer"].as_str())
        .filter(|p| !p.is_empty());
    let mut matched_entry = json!({ "url": address, "ruleId": id, "deadline": deadline });
    if let Some(pointer) = pointer {
        let parsed: Option<Value> = velella_ebb::validate::js::parse(content).ok();
        let value = match &parsed {
            Some(parsed) => evaluate_json_pointer(parsed, pointer)?,
            None => None,
        };
        let entry = |expected: &str, actual: Option<String>| json!({ "url": address, "ruleIds": [id], "expected": expected, "actual": actual, "pointer": pointer });
        let Some(value) = value else {
            changed.push(entry(deadline.unwrap_or_default(), None));
            return Ok(true);
        };
        let Some(deadline) = deadline else {
            return Ok(false);
        };
        let actual = show(value);
        let actual = js::trim(&actual);
        if !date_matches(deadline, actual) {
            changed.push(entry(deadline, Some(actual.to_owned())));
            return Ok(true);
        }
        matched_entry["pointer"] = json!(pointer);
    } else {
        let Some(deadline) = deadline else {
            return Ok(false);
        };
        if !contains_date(content, deadline) {
            missing.push(json!({ "url": address, "ruleIds": [id], "deadline": deadline }));
            return Ok(true);
        }
    }
    if let Some(matched) = matched {
        matched.push(matched_entry);
    }
    Ok(false)
}

/// `staleRules`, from the fields it reads: callers may hold registries that do not validate.
fn stale_rows(name: &str, registry: &Value, now: DateTime<Utc>) -> Vec<Value> {
    let window = registry["freshness"]["maxReviewAgeDays"]
        .as_i64()
        .unwrap_or(DEFAULT_MAX_REVIEW_AGE_DAYS);
    list(registry, "rules")
        .iter()
        .filter_map(|rule| {
            let reviewed = rule["provenance"]["reviewedAt"].as_str()?;
            let day = reviewed.parse::<chrono::NaiveDate>().ok()?;
            let age = (now.date_naive() - day).num_days();
            (age > window).then(|| {
                json!({
                    "registry": name,
                    "ruleId": rule["id"],
                    "reviewedAt": reviewed,
                    "ageDays": age,
                    "maxReviewAgeDays": window,
                })
            })
        })
        .collect()
}

/// Runs every check. `observe` is injected so tests never touch the network.
pub fn check_sources(
    registries: &[NamedRegistry],
    lock: &Value,
    now: DateTime<Utc>,
    observe: &(dyn Fn(&str) -> SourceObservation + Sync),
    concurrency: Option<usize>,
) -> Result<(Value, Observations)> {
    let mut rules_by_url: IndexMap<String, Vec<&Value>> = IndexMap::new();
    let mut rule_count = 0;
    let mut stale = Vec::new();
    let mut due = Vec::new();
    let today = now.format("%Y-%m-%d").to_string();
    for NamedRegistry { name, registry } in registries {
        stale.extend(stale_rows(name, registry, now));
        for rule in list(registry, "rules") {
            rule_count += 1;
            if rule["event"] == "scheduled-end-of-life"
                && let Some(deadline) = rule["deadline"].as_str()
                && deadline < today.as_str()
            {
                due.push(json!({ "registry": name, "ruleId": rule["id"], "deadline": deadline }));
            }
            for source in list(rule, "sources") {
                rules_by_url
                    .entry(text(source, "url").to_owned())
                    .or_default()
                    .push(rule);
            }
        }
    }

    let mut urls: Vec<&String> = rules_by_url.keys().collect();
    urls.sort_by(|a, b| js::cmp(a, b));
    let limiter = HostRateLimiter::new(2);
    let observe_limited = |address: &str| {
        let _slot = limiter.acquire(address);
        observe(address)
    };
    let observed = in_batches(&urls, concurrency.unwrap_or(4), |address| {
        observe_limited(address)
    });
    let observations: Observations = urls.iter().map(|u| (*u).clone()).zip(observed).collect();
    let ids = |address: &str| {
        let mut ids: Vec<&str> = rules_by_url[address]
            .iter()
            .map(|r| text(r, "id"))
            .collect();
        ids.sort_by(|a, b| js::cmp(a, b));
        ids.dedup();
        ids
    };

    let (mut unreachable, mut changed, mut blocked, mut unrecorded) =
        (Vec::new(), Vec::new(), Vec::new(), Vec::new());
    let (mut date_missing, mut date_changed, mut archived_only, mut content_changed) =
        (Vec::new(), Vec::new(), Vec::new(), Vec::new());
    let (mut reachable, mut matched) = (Vec::new(), Vec::new());
    let mut ok = 0;

    for address in &urls {
        let address = address.as_str();
        let observation = &observations[address];
        let rules = &rules_by_url[address];

        if is_bot_challenge(observation) {
            blocked.push(
                json!({ "url": address, "status": observation.status, "ruleIds": ids(address) }),
            );
            continue;
        }

        if !observation.success() {
            // An archived copy stands in when the primary source is dead.
            let archive = rules
                .iter()
                .find_map(|r| {
                    list(r, "sources")
                        .iter()
                        .find(|s| s["url"] == address && !text(s, "archiveUrl").is_empty())
                })
                .map(|s| text(s, "archiveUrl"))
                .or_else(|| lock["sources"][address]["archiveUrl"].as_str())
                .filter(|a| !a.is_empty());
            let reason = observation.error.clone().unwrap_or_else(|| {
                let status = observation
                    .status
                    .map_or_else(|| "null".to_owned(), |s| s.to_string());
                format!("HTTP {status}")
            });
            let mut archived = false;
            if let Some(archive) = archive {
                let copy = observe_limited(archive);
                if copy.success() {
                    archived = true;
                    archived_only.push(json!({
                        "url": address, "archiveUrl": archive, "reason": reason, "ruleIds": ids(address),
                    }));
                    let content = copy
                        .content_snippet
                        .as_deref()
                        .or(copy.title.as_deref())
                        .unwrap_or_default();
                    for rule in rules {
                        check_dates(
                            address,
                            rule,
                            content,
                            &mut date_missing,
                            &mut date_changed,
                            None,
                        )?;
                    }
                }
            }
            if !archived {
                unreachable
                    .push(json!({ "url": address, "reason": reason, "ruleIds": ids(address) }));
            }
            continue;
        }

        reachable.push(address);
        let recorded = &lock["sources"][address];
        if recorded.is_null() {
            unrecorded.push(json!({ "url": address, "ruleIds": ids(address) }));
            continue;
        }
        let final_url = observation.final_url.as_deref().unwrap_or_default();

        let before = text(recorded, "contentHash");
        if !before.is_empty()
            && let Some(snippet) = observation.snippet()
        {
            let after = content_fingerprint(snippet);
            if before != after {
                content_changed.push(
                    json!({ "url": address, "before": before, "after": after, "ruleIds": ids(address) }),
                );
            }
        }

        let mut reasons = Vec::new();
        if normalize_url(text(recorded, "finalUrl"))? != normalize_url(final_url)? {
            reasons.push("final-url");
        }
        if normalize_text(recorded["title"].as_str())
            != normalize_text(observation.title.as_deref())
        {
            reasons.push("title");
        }
        if observation.redirected == Some(true) {
            let (asked, got) = (parse_url(address)?, parse_url(final_url)?);
            if (asked.path != got.path || hostname(&asked) != hostname(&got))
                && !reasons.contains(&"final-url")
            {
                reasons.push("redirect");
            }
        }
        if let Some(snippet) = observation.snippet() {
            let tokens: Vec<String> = rules
                .iter()
                .flat_map(|r| extract_rule_version_tokens(r))
                .collect();
            if !tokens.is_empty() {
                let full = format!(
                    "{} {snippet}",
                    observation.title.as_deref().unwrap_or_default()
                )
                .to_lowercase();
                if !tokens.iter().any(|t| full.contains(&t.to_lowercase())) {
                    reasons.push("version-missing");
                }
            }
        }
        if !reasons.is_empty() {
            changed.push(json!({
                "url": address,
                "reasons": reasons,
                "recorded": recorded,
                "current": { "finalUrl": final_url, "title": observation.title },
                "ruleIds": ids(address),
            }));
        }

        let content = observation
            .content_snippet
            .as_deref()
            .or(observation.title.as_deref())
            .unwrap_or_default();
        let mut failed = false;
        for rule in rules {
            failed |= check_dates(
                address,
                rule,
                content,
                &mut date_missing,
                &mut date_changed,
                Some(&mut matched),
            )?;
        }
        if reasons.is_empty() && !failed {
            ok += 1;
        }
    }

    stale.sort_by(|a, b| {
        locale_compare(text(a, "registry"), text(b, "registry"))
            .then_with(|| locale_compare(text(a, "ruleId"), text(b, "ruleId")))
    });
    due.sort_by(|a, b| {
        locale_compare(text(a, "deadline"), text(b, "deadline"))
            .then_with(|| locale_compare(text(a, "ruleId"), text(b, "ruleId")))
    });
    let report = json!({
        "schemaVersion": SOURCE_CHECK_SCHEMA,
        "checkedAt": now.to_rfc3339_opts(SecondsFormat::Millis, true),
        "registries": registries.len(),
        "rules": rule_count,
        "sources": urls.len(),
        "ok": ok,
        "reachableSources": reachable,
        "matchedDates": matched,
        "stale": stale,
        "duePromotion": due,
        "unreachable": unreachable,
        "changed": changed,
        "blocked": blocked,
        "unrecorded": unrecorded,
        "date-missing": date_missing,
        "date-changed": date_changed,
        "archived-only": archived_only,
        "content-changed": content_changed,
    });
    Ok((report, observations))
}

fn in_category(report: &Value, category: &str, address: &str) -> bool {
    list(report, category).iter().any(|e| e["url"] == address)
}

/// The lock after a maintainer accepts what was observed; failures and challenge pages keep their entry.
pub fn updated_lock(
    lock: &Value,
    observations: &Observations,
    now: DateTime<Utc>,
    report: Option<&Value>,
) -> Value {
    let mut entries: Vec<_> = observations.iter().collect();
    entries.sort_by(|(a, _), (b, _)| locale_compare(a, b));
    let mut sources = Map::new();
    for (address, observation) in entries {
        let existing = lock["sources"].get(address);
        let field = |name: &str| {
            existing
                .and_then(|e| e[name].as_str())
                .filter(|v| !v.is_empty())
        };
        if !is_bot_challenge(observation) && observation.success() {
            let status = match report {
                Some(report) if in_category(report, "changed", address) => Some("changed"),
                Some(report) if in_category(report, "date-changed", address) => {
                    Some("date-changed")
                }
                Some(report) if in_category(report, "date-missing", address) => {
                    Some("date-missing")
                }
                Some(_) => Some("ok"),
                None => existing.and_then(|e| e["status"].as_str()),
            };
            let hash = observation
                .snippet()
                .map(content_fingerprint)
                .or_else(|| field("contentHash").map(str::to_owned));
            let mut entry = json!({
                "finalUrl": observation.final_url,
                "title": observation.title,
                "checkedAt": now.format("%Y-%m-%d").to_string(),
            });
            for (key, value) in [
                ("status", status),
                ("archiveUrl", field("archiveUrl")),
                ("archivedAt", field("archivedAt")),
                ("contentHash", hash.as_deref()),
            ] {
                if let Some(value) = value {
                    entry[key] = json!(value);
                }
            }
            sources.insert(address.clone(), entry);
        } else if let Some(existing) = existing {
            sources.insert(address.clone(), existing.clone());
        }
    }
    json!({ "schemaVersion": SOURCE_LOCK_SCHEMA, "sources": sources })
}

/// The asked categories that the report holds something in.
pub fn failing_categories(report: &Value, fail_on: &[String]) -> Vec<String> {
    fail_on
        .iter()
        .filter(|category| !list(report, category).is_empty())
        .cloned()
        .collect()
}

fn rule_list(entry: &Value) -> String {
    list(entry, "ruleIds")
        .iter()
        .map(|id| format!("`{}`", show(id)))
        .collect::<Vec<_>>()
        .join(", ")
}

/// The Markdown summary of a report.
pub fn render_summary(report: &Value) -> String {
    let count = |key: &str| list(report, key).len();
    let mut lines: Vec<String> = vec![
        "## Source freshness".into(),
        String::new(),
        format!(
            "Checked {} sources behind {} rules on {}.",
            report["sources"],
            report["rules"],
            js::prefix(text(report, "checkedAt"), 10)
        ),
        String::new(),
        "| Result | Count |".into(),
        "|---|---|".into(),
        format!("| Unchanged | {} |", report["ok"]),
    ];
    for (label, key) in [
        ("Stale rules (past their review window)", "stale"),
        (
            "Scheduled rules whose date has passed (due for promotion)",
            "duePromotion",
        ),
        ("Changed sources (moved or retitled)", "changed"),
        ("Unreachable sources", "unreachable"),
        (
            "Archived only (dead source with verified archive)",
            "archived-only",
        ),
        ("Date missing from source", "date-missing"),
        ("Date changed in structured source", "date-changed"),
        ("Blocked by a bot challenge (not verifiable)", "blocked"),
        ("Not recorded yet", "unrecorded"),
        (
            "Content fingerprint changed (informational)",
            "content-changed",
        ),
    ] {
        lines.push(format!("| {label} | {} |", count(key)));
    }
    lines.push(String::new());
    let mut section = |title: &str, key: &str, item: &dyn Fn(&Value) -> String| {
        let items: Vec<String> = list(report, key).iter().map(item).collect();
        if !items.is_empty() {
            lines.push(format!("### {title}"));
            lines.push(String::new());
            lines.extend(items);
            lines.push(String::new());
        }
    };
    section("Stale rules", "stale", &|e| {
        format!(
            "- `{}` ({}): reviewed {}, {} days ago; window is {}",
            text(e, "ruleId"),
            text(e, "registry"),
            text(e, "reviewedAt"),
            e["ageDays"],
            e["maxReviewAgeDays"]
        )
    });
    section("Due for promotion", "duePromotion", &|e| {
        format!(
            "- `{}` ({}): announced for {}; change it to the end-of-support or end-of-life rule, keeping its id",
            text(e, "ruleId"),
            text(e, "registry"),
            text(e, "deadline")
        )
    });
    section("Changed sources", "changed", &|e| {
        let reasons: Vec<String> = list(e, "reasons").iter().map(show).collect();
        format!(
            "- {} ({}) → {}; rules: {}",
            text(e, "url"),
            reasons.join(", "),
            text(&e["current"], "finalUrl"),
            rule_list(e)
        )
    });
    section("Content fingerprints changed", "content-changed", &|e| {
        format!("- {}", text(e, "url"))
    });
    section("Unreachable sources", "unreachable", &|e| {
        format!(
            "- {}: {}; rules: {}",
            text(e, "url"),
            text(e, "reason"),
            rule_list(e)
        )
    });
    section("Archived only", "archived-only", &|e| {
        format!(
            "- {} (archive: {}); rules: {}",
            text(e, "url"),
            text(e, "archiveUrl"),
            rule_list(e)
        )
    });
    section("Date missing from source", "date-missing", &|e| {
        format!(
            "- {} (deadline {}); rules: {}",
            text(e, "url"),
            text(e, "deadline"),
            rule_list(e)
        )
    });
    section("Date changed in structured source", "date-changed", &|e| {
        let pointer = match text(e, "pointer") {
            "" => String::new(),
            pointer => format!(" at {pointer}"),
        };
        format!(
            "- {} (expected {}, found {}{pointer}); rules: {}",
            text(e, "url"),
            text(e, "expected"),
            e["actual"].as_str().unwrap_or("unresolved"),
            rule_list(e)
        )
    });
    section("Blocked by a bot challenge", "blocked", &|e| {
        format!(
            "- {} (HTTP {}); rules: {}",
            text(e, "url"),
            e["status"],
            rule_list(e)
        )
    });
    section("Not recorded yet", "unrecorded", &|e| {
        format!("- {}", text(e, "url"))
    });
    lines.push("Rules are never edited by this check. Verify each item against its evidence, update the rule and its provenance, and refresh `registry/sources.lock.json` with `node dist/tools/sources/check-sources.js --update-lock`.".into());
    lines.join("\n") + "\n"
}

/// The parts of a `github.com/<owner>/<repo>/blob/<ref>/<path>` address.
#[derive(Debug, PartialEq, Serialize)]
pub struct BlobUrl {
    pub owner: String,
    pub repo: String,
    #[serde(rename = "ref")]
    pub reference: String,
    pub path: String,
}

/// Splits a GitHub blob address.
pub fn normalize_git_hub_blob_url(address: &str) -> Option<BlobUrl> {
    let found = js::first(
        re!(r"^https?://github\.com/([^/]+)/([^/]+)/blob/([^/]+)/(.+)$"),
        address,
    )?;
    Some(BlobUrl {
        owner: js::group(&found, 1).to_owned(),
        repo: js::group(&found, 2).to_owned(),
        reference: js::group(&found, 3).to_owned(),
        path: js::group(&found, 4).to_owned(),
    })
}

/// A request's failure with the message TypeScript reports.
fn request_error(message: &str, timeout: Duration) -> String {
    if message.to_lowercase().contains("timeout") {
        format!("Source request timed out after {} ms", timeout.as_millis())
    } else {
        "fetch failed".to_owned()
    }
}

fn base64(text: &str) -> Vec<u8> {
    let (mut out, mut buffer, mut bits) = (Vec::new(), 0u32, 0);
    for byte in text.bytes() {
        let value = match byte {
            b'A'..=b'Z' => byte - b'A',
            b'a'..=b'z' => byte - b'a' + 26,
            b'0'..=b'9' => byte - b'0' + 52,
            b'+' | b'-' => 62,
            b'/' | b'_' => 63,
            b'=' => break,
            _ => continue,
        };
        buffer = (buffer << 6) | u32::from(value);
        bits += 6;
        if bits >= 8 {
            bits -= 8;
            out.push((buffer >> bits) as u8);
        }
    }
    out
}

/// Reads a GitHub blob through the contents API; `None` for other addresses.
pub fn fetch_git_hub_file_via_api(
    address: &str,
    token: Option<&str>,
    wire: &dyn Wire,
    timeout: Duration,
) -> Option<SourceObservation> {
    let blob = normalize_git_hub_blob_url(address)?;
    let api = format!(
        "https://api.github.com/repos/{}/{}/contents/{}?ref={}",
        blob.owner, blob.repo, blob.path, blob.reference
    );
    let mut headers = vec![
        ("user-agent".to_owned(), SOURCE_USER_AGENT.to_owned()),
        (
            "accept".to_owned(),
            "application/vnd.github.v3+json".to_owned(),
        ),
    ];
    let environment = || {
        ["GH_TOKEN", "GITHUB_TOKEN"]
            .iter()
            .find_map(|name| std::env::var(name).ok().filter(|v| !v.is_empty()))
    };
    if let Some(token) = token
        .filter(|t| !t.is_empty())
        .map(str::to_owned)
        .or_else(environment)
    {
        headers.push(("authorization".to_owned(), format!("Bearer {token}")));
    }
    let failed = |status: Option<u16>, error: String| SourceObservation {
        status,
        final_url: Some(address.to_owned()),
        error: Some(error),
        ..SourceObservation::default()
    };
    let response = wire.send(&Request {
        url: api,
        body: None,
        headers,
        follow: true,
        timeout,
    });
    Some(match response {
        Err(message) => failed(None, request_error(&message, timeout)),
        Ok(response) => match response.status {
            404 => failed(Some(404), "File not found via GitHub API".to_owned()),
            status @ (403 | 429) => {
                failed(Some(status), format!("GitHub API rate limited ({status})"))
            }
            status if !(200..300).contains(&status) => {
                failed(Some(status), format!("GitHub API error {status}"))
            }
            _ => match velella_ebb::validate::js::parse(&String::from_utf8_lossy(&response.body)) {
                Err(error) => failed(None, error.message),
                Ok(data) => {
                    let content = if data["encoding"] == "base64" {
                        String::from_utf8_lossy(&base64(text(&data, "content"))).into_owned()
                    } else {
                        String::new()
                    };
                    let name = data["name"].as_str().unwrap_or(&blob.path);
                    SourceObservation {
                        status: Some(200),
                        final_url: Some(address.to_owned()),
                        title: Some(format!("{}/{}: {name}", blob.owner, blob.repo)),
                        content_snippet: Some(content),
                        ..SourceObservation::default()
                    }
                }
            },
        },
    })
}

/// One page as curl read it.
#[derive(Clone, Debug)]
pub struct CurlResponse {
    pub status: u16,
    pub final_url: String,
    pub body: String,
}

const SOURCE_USER_AGENT: &str = "ebb-source-check (+https://github.com/velella-sh/ebb)";

/// The Internet Archive answers some clients with 429 pages while curl is served. No identity is faked.
pub fn curl_fetch(
    address: &str,
    timeout: Duration,
    max_text_length: usize,
) -> std::result::Result<CurlResponse, String> {
    let marker = "\n@@ebb-curl@@";
    let seconds = timeout.as_millis().div_ceil(1000).max(1).to_string();
    let write_out = format!("{marker}%{{http_code}} %{{url_effective}}");
    let result = Command::new("curl")
        .args(["--silent", "--location", "--max-time", &seconds])
        .args(["--user-agent", SOURCE_USER_AGENT])
        .args([
            "--header",
            "accept: text/html,application/xhtml+xml,application/json,*/*;q=0.8",
        ])
        .args(["--header", "accept-language: en-US,en;q=0.9"])
        .args(["--write-out", &write_out, "--", address])
        .output()
        .map_err(|e| format!("spawn curl {e}"))?;
    if !result.status.success() {
        return Err(format!(
            "Command failed: curl {}",
            String::from_utf8_lossy(&result.stderr)
        ));
    }
    let stdout = String::from_utf8_lossy(&result.stdout);
    let (body, trailer) = stdout
        .rsplit_once(marker)
        .ok_or("curl returned no HTTP status")?;
    let (code, final_url) = trailer.split_once(' ').unwrap_or((trailer, ""));
    let status = code
        .parse()
        .ok()
        .filter(|status| *status != 0)
        .ok_or("curl returned no HTTP status")?;
    Ok(CurlResponse {
        status,
        final_url: if final_url.is_empty() {
            address
        } else {
            final_url
        }
        .to_owned(),
        body: js::prefix(body, max_text_length).to_owned(),
    })
}

pub type Curl<'a> =
    dyn Fn(&str, Duration, usize) -> std::result::Result<CurlResponse, String> + Sync + 'a;

/// How [`fetch_observation`] reads a page.
pub struct Fetch<'a> {
    pub timeout: Duration,
    pub max_retries: u32,
    pub sleep: &'a (dyn Fn(Duration) + Sync),
    pub include_snippet: bool,
    pub token: Option<&'a str>,
    pub wire: &'a dyn Wire,
    pub max_text_length: usize,
    pub curl: &'a Curl<'a>,
}

impl Default for Fetch<'_> {
    fn default() -> Self {
        Self {
            timeout: Duration::from_secs(15),
            max_retries: 2,
            sleep: &std::thread::sleep,
            include_snippet: false,
            token: None,
            wire: &Network,
            max_text_length: 262_144,
            curl: &curl_fetch,
        }
    }
}

/// Fetches one page, retrying on 429 and 5xx with backoff, and reads the start of the body.
pub fn fetch_observation(address: &str, fetch: &Fetch) -> Result<SourceObservation> {
    if let Some(observation) =
        fetch_git_hub_file_via_api(address, fetch.token, fetch.wire, fetch.timeout)
    {
        return Ok(observation);
    }
    let mut last = SourceObservation {
        error: Some("not attempted".to_owned()),
        ..SourceObservation::default()
    };
    // The Internet Archive rate-limits by volume and recovers slowly.
    let wayback = url(address).is_some_and(|u| hostname(&u) == "web.archive.org");
    let attempts = if wayback {
        fetch.max_retries.max(5)
    } else {
        fetch.max_retries
    };
    let failed = |message: &str| SourceObservation {
        error: Some(js::prefix(message, 120).to_owned()),
        ..SourceObservation::default()
    };
    let limited = |status: Option<u16>| status.is_some_and(|s| s == 429 || s >= 500);
    for attempt in 0..attempts {
        let retry = attempt + 1 < attempts;
        let backoff = |base: u64, cap: u64| {
            Duration::from_millis(base.saturating_mul(2u64.saturating_pow(attempt)).min(cap))
        };
        let read = || -> std::result::Result<(SourceObservation, Option<String>), String> {
            let observation =
                |status, final_url: String, redirected: bool, head: &str| SourceObservation {
                    status: Some(status),
                    final_url: Some(final_url),
                    title: title_of(head),
                    error: None,
                    redirected: (fetch.include_snippet && redirected).then_some(true),
                    content_snippet: (fetch.include_snippet && !head.is_empty())
                        .then(|| head.to_owned()),
                };
            let moved = |to: &str| -> std::result::Result<bool, String> {
                Ok(normalize_url(address).map_err(|e| e.0)?
                    != normalize_url(to).map_err(|e| e.0)?)
            };
            if wayback {
                let response = (fetch.curl)(address, fetch.timeout, fetch.max_text_length)?;
                let redirected = moved(&response.final_url)?;
                return Ok((
                    observation(
                        response.status,
                        response.final_url,
                        redirected,
                        &response.body,
                    ),
                    None,
                ));
            }
            let response = fetch
                .wire
                .send(&Request {
                    url: address.to_owned(),
                    body: None,
                    headers: [
                        ("user-agent", SOURCE_USER_AGENT),
                        (
                            "accept",
                            "text/html,application/xhtml+xml,application/json,*/*;q=0.8",
                        ),
                        // So a localized redirect or title does not look like a moved source.
                        ("accept-language", "en-US,en;q=0.9"),
                    ]
                    .map(|(name, value)| (name.to_owned(), value.to_owned()))
                    .to_vec(),
                    follow: true,
                    timeout: fetch.timeout,
                })
                .map_err(|message| request_error(&message, fetch.timeout))?;
            let final_url = if response.url.is_empty() {
                address.to_owned()
            } else {
                response.url.clone()
            };
            let redirected = moved(&final_url)?;
            let body = String::from_utf8_lossy(&response.body);
            // shortcut: TypeScript keeps whole stream chunks, so a longer page's snippet can differ.
            let head = js::prefix(&body, fetch.max_text_length);
            Ok((
                observation(response.status, final_url, redirected, head),
                response.headers.get("retry-after").cloned(),
            ))
        };
        match read() {
            Ok((observation, retry_after)) => {
                last = observation;
                if limited(last.status) && retry {
                    let mut delay = if wayback {
                        backoff(3000, 60_000)
                    } else {
                        backoff(500, 4000)
                    };
                    if !wayback
                        && let Some(seconds) = retry_after
                            .and_then(|v| js::trim(&v).parse::<f64>().ok())
                            .filter(|s| *s > 0.0)
                    {
                        delay = Duration::from_millis((seconds * 1000.0).min(10_000.0) as u64);
                    }
                    (fetch.sleep)(delay);
                    continue;
                }
                return Ok(last);
            }
            Err(message) => {
                last = failed(&message);
                if retry {
                    (fetch.sleep)(backoff(500, 2000));
                }
            }
        }
    }
    Ok(last)
}

pub const DEAD_SOURCE_MARKER_PREFIX: &str = "<!-- ebb-dead-source:";
pub const DEAD_SOURCE_LABELS: [&str; 5] = [
    "good first issue",
    "help wanted",
    "area: data",
    "type: task",
    "lane: free-agent",
];

/// The issue that reports one unreachable source.
#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DeadSourceIssue {
    pub url: String,
    pub rule_ids: Vec<String>,
    pub reason: String,
    pub title: String,
    pub body: String,
    pub labels: [&'static str; 5],
}

fn dead_source_hash(address: &str) -> String {
    sha256(address.as_bytes())[..16].to_owned()
}

/// The hidden line that ties an issue to its source.
pub fn format_dead_source_marker(address: &str) -> String {
    format!(
        "{DEAD_SOURCE_MARKER_PREFIX} {} -->",
        dead_source_hash(address)
    )
}

/// The source hash of an issue body.
pub fn extract_dead_source_hash(body: &str) -> Option<String> {
    let found = js::first(re!(r"<!--\s*ebb-dead-source:\s*([a-f0-9]+)\s*-->"), body)?;
    Some(js::group(&found, 1).to_owned())
}

/// The issue text for one entry of the report's `unreachable` list.
pub fn render_dead_source_issue(entry: &Value) -> DeadSourceIssue {
    let address = text(entry, "url").to_owned();
    let reason = text(entry, "reason").to_owned();
    let rule_ids: Vec<String> = list(entry, "ruleIds").iter().map(show).collect();
    let title = format!(
        "data: broken source URL for {}",
        rule_ids.first().map_or("rule", String::as_str)
    );
    let body = format!(
        "{}
### Evidence source unreachable

The authoritative evidence source behind lifecycle rules is no longer reachable:

- **Source URL**: `{address}`
- **Error / Reason**: `{reason}`
- **Affected rules**: {}

## Context & Contribution Guide

This is a **good first issue** for community contributors.

### How to fix:
1. Locate where this evidence moved:
   - Check the vendor's updated documentation or migration guide.
   - Or find an archived snapshot on [Wayback Machine (archive.org)](https://web.archive.org/).
2. Confirm the new page documents the lifecycle status and version constraints.
3. Update `sources` in `registry/<ecosystem>.json` with the new URL (or add an `archiveUrl`).
4. Update `provenance.reviewedAt` to today and verify with `npm run check`.
5. Open a pull request!
",
        format_dead_source_marker(&address),
        rule_list(entry)
    );
    DeadSourceIssue {
        url: address,
        rule_ids,
        reason,
        title,
        body,
        labels: DEAD_SOURCE_LABELS,
    }
}

#[derive(Clone, Debug, Default, Deserialize)]
#[serde(default)]
pub struct IssueRecord {
    pub number: Option<u64>,
    pub title: String,
    pub body: String,
    pub state: Option<String>,
}

/// The issue tracker; tests replace it.
pub trait IssueRunner {
    fn list_existing(&self, repo: Option<&str>) -> Result<Vec<IssueRecord>>;
    fn create_issue(&self, issue: &DeadSourceIssue, repo: Option<&str>) -> Result<u64>;
    /// `false` when the tracker cannot edit issues.
    fn updates(&self) -> bool {
        true
    }
    fn update_issue(&self, number: u64, body: &str, repo: Option<&str>) -> Result<()>;
    /// `false` when the tracker cannot close issues.
    fn closes(&self) -> bool {
        true
    }
    fn close_issue(&self, number: u64, comment: &str, repo: Option<&str>) -> Result<()>;
}

fn run(program: &str, arguments: &[&str]) -> Result<String> {
    let output = Command::new(program).args(arguments).output()?;
    if !output.status.success() {
        return Err(Error(format!(
            "Command failed: {program} {}\n{}",
            arguments.join(" "),
            String::from_utf8_lossy(&output.stderr)
        )));
    }
    Ok(String::from_utf8_lossy(&output.stdout).into_owned())
}

fn gh<'a>(mut arguments: Vec<&'a str>, repo: Option<&'a str>) -> Result<String> {
    if let Some(repo) = repo.filter(|r| !r.is_empty()) {
        arguments.extend(["--repo", repo]);
    }
    run("gh", &arguments)
}

/// Issues through the `gh` command.
pub struct GitHubRunner;

impl IssueRunner for GitHubRunner {
    fn list_existing(&self, repo: Option<&str>) -> Result<Vec<IssueRecord>> {
        let out = gh(
            vec![
                "issue",
                "list",
                "--json",
                "number,title,body,state",
                "--limit",
                "100",
            ],
            repo,
        )?;
        Ok(serde_json::from_str(if out.is_empty() {
            "[]"
        } else {
            &out
        })?)
    }

    fn create_issue(&self, issue: &DeadSourceIssue, repo: Option<&str>) -> Result<u64> {
        let mut arguments = vec![
            "issue",
            "create",
            "--title",
            &issue.title,
            "--body",
            &issue.body,
        ];
        for label in issue.labels {
            arguments.extend(["--label", label]);
        }
        let out = gh(arguments, repo)?;
        Ok(js::first(re!(r"/issues/(\d+)"), &out)
            .and_then(|found| js::group(&found, 1).parse().ok())
            .unwrap_or(0))
    }

    fn update_issue(&self, number: u64, body: &str, repo: Option<&str>) -> Result<()> {
        gh(
            vec!["issue", "edit", &number.to_string(), "--body", body],
            repo,
        )
        .map(drop)
    }

    fn close_issue(&self, number: u64, comment: &str, repo: Option<&str>) -> Result<()> {
        gh(
            vec!["issue", "close", &number.to_string(), "--comment", comment],
            repo,
        )
        .map(drop)
    }
}

pub struct IssueOptions<'a> {
    pub max_open: usize,
    pub repo: Option<&'a str>,
    pub dry_run: bool,
    /// Holds `firstFailedAt`: a source is reported only after failing twice, 24 hours apart.
    pub lock: Option<&'a mut Value>,
    pub now: DateTime<Utc>,
}

impl Default for IssueOptions<'_> {
    fn default() -> Self {
        Self {
            max_open: 10,
            repo: None,
            dry_run: false,
            lock: None,
            now: Utc::now(),
        }
    }
}

#[derive(Debug, Default, Serialize)]
pub struct IssueResult {
    pub opened: Vec<DeadSourceIssue>,
    pub updated: Vec<DeadSourceIssue>,
    pub closed: Vec<u64>,
    pub skipped: Vec<String>,
}

/// Opens, updates and closes the dead-source issues for a report.
pub fn open_dead_source_issues(
    report: &Value,
    runner: &dyn IssueRunner,
    mut options: IssueOptions,
) -> Result<IssueResult> {
    let mut tracked: IndexMap<String, IssueRecord> = IndexMap::new();
    let mut open = 0usize;
    for issue in runner.list_existing(options.repo)? {
        if let Some(hash) = extract_dead_source_hash(&issue.body)
            && issue
                .state
                .as_deref()
                .is_none_or(|s| s.is_empty() || s.eq_ignore_ascii_case("open"))
        {
            tracked.insert(hash, issue);
            open += 1;
        }
    }
    let mut result = IssueResult::default();
    let unreachable = list(report, "unreachable");
    let current: IndexSet<String> = unreachable
        .iter()
        .map(|e| dead_source_hash(text(e, "url")))
        .collect();
    for (hash, issue) in &tracked {
        if !current.contains(hash)
            && runner.closes()
            && let Some(number) = issue.number.filter(|n| *n != 0)
        {
            if !options.dry_run {
                runner.close_issue(
                    number,
                    "Evidence source is now reachable; closing automatic issue.",
                    options.repo,
                )?;
            }
            result.closed.push(number);
            open = open.saturating_sub(1);
        }
    }

    for entry in unreachable {
        let address = text(entry, "url");
        let hash = dead_source_hash(address);
        let rendered = render_dead_source_issue(entry);
        if let Some(existing) = tracked.get(&hash) {
            match existing.number.filter(|n| *n != 0 && runner.updates()) {
                Some(number) => {
                    if !options.dry_run {
                        runner.update_issue(number, &rendered.body, options.repo)?;
                    }
                    result.updated.push(rendered);
                }
                None => result.skipped.push(address.to_owned()),
            }
            continue;
        }
        if let Some(lock) = options.lock.as_deref_mut() {
            let locked = lock
                .get_mut("sources")
                .and_then(|s| s.get_mut(address))
                .filter(|e| !e.is_null());
            let first = locked.as_ref().map(|e| text(e, "firstFailedAt").to_owned());
            match first.filter(|f| !f.is_empty()) {
                None => {
                    if let Some(locked) = locked {
                        locked["firstFailedAt"] =
                            json!(options.now.to_rfc3339_opts(SecondsFormat::Millis, true));
                    }
                    result.skipped.push(address.to_owned());
                    continue;
                }
                Some(first) => {
                    if DateTime::parse_from_rfc3339(&first).is_ok_and(|first| {
                        options.now.timestamp_millis() - first.timestamp_millis() < 86_400_000
                    }) {
                        result.skipped.push(address.to_owned());
                        continue;
                    }
                }
            }
        }
        if open >= options.max_open {
            break;
        }
        if !options.dry_run {
            runner.create_issue(&rendered, options.repo)?;
        }
        tracked.insert(
            hash,
            IssueRecord {
                title: rendered.title.clone(),
                body: rendered.body.clone(),
                ..IssueRecord::default()
            },
        );
        result.opened.push(rendered);
        open += 1;
    }
    Ok(result)
}

/// Proposes lock file updates for verified, unchanged sources.
pub fn propose_date_bumps(
    report: &Value,
    lock: &Value,
    observations: &Observations,
    now: DateTime<Utc>,
    lock_path: &Path,
    dry_run: bool,
    repo: Option<&str>,
) -> Result<(usize, String)> {
    let problems = [
        "unreachable",
        "changed",
        "blocked",
        "unrecorded",
        "date-missing",
        "date-changed",
        "archived-only",
    ];
    let today = now.format("%Y-%m-%d").to_string();
    let candidates: Vec<(&String, String)> = lock["sources"]
        .as_object()
        .into_iter()
        .flatten()
        .filter(|(address, entry)| {
            !problems.iter().any(|c| in_category(report, c, address))
                && observations
                    .get(*address)
                    .is_some_and(SourceObservation::success)
                && entry["checkedAt"] != today.as_str()
        })
        .map(|(address, entry)| (address, text(entry, "checkedAt").to_owned()))
        .collect();
    let count = candidates.len();
    if count == 0 {
        return Ok((0, "Nothing to bump.".to_owned()));
    }
    let new_lock = updated_lock(lock, observations, now, Some(report));
    if dry_run {
        return Ok((count, format!("Dry run: {count} sources to bump.")));
    }
    output::write_file(lock_path, output::json_text(&new_lock)?)?;
    let mut body = vec![
        "## Source date bumps".to_owned(),
        String::new(),
        format!(
            "Verified {count} sources on {today}. All sources are reachable, unchanged, and dates verified."
        ),
        String::new(),
        "| Source URL | Checked |".to_owned(),
        "|---|---|".to_owned(),
    ];
    body.extend(
        candidates
            .iter()
            .map(|(address, old)| format!("| `{address}` | {today} (was {old}) |")),
    );
    body.push(String::new());
    body.push("> Note: `provenance.reviewedAt` was not changed; the reachability report does not verify the full rule against its evidence.".to_owned());
    let body = body.join("\n");
    let branch = format!("sources/bump-{today}");
    let publish = || -> Result<String> {
        let path = lock_path.to_string_lossy();
        run("git", &["checkout", "-b", &branch])?;
        run("git", &["add", &path])?;
        run(
            "git",
            &[
                "commit",
                "-m",
                &format!("data: bump verified source dates for {today}"),
            ],
        )?;
        run("git", &["push", "-u", "origin", &branch])?;
        let title = format!("data: source date bumps for {today}");
        gh(
            vec![
                "pr", "create", "--title", &title, "--body", &body, "--head", &branch,
            ],
            repo,
        )
    };
    Ok(match publish() {
        Ok(out) => (count, format!("Opened PR: {}", js::trim(&out))),
        Err(error) => (count, format!("Created branch with bumps: {error}")),
    })
}

/// Every v2 registry of a directory, validated, in file name order.
pub fn load_registries(directory: &Path) -> Result<Vec<NamedRegistry>> {
    let mut names = Vec::new();
    for entry in std::fs::read_dir(directory)? {
        let name = entry?.file_name().to_string_lossy().into_owned();
        if name.ends_with(".json") && !name.starts_with("sources.") {
            names.push(name);
        }
    }
    names.sort_by(|a, b| js::cmp(a, b));
    let mut registries = Vec::new();
    for file in names {
        let value: Value = serde_json::from_str(&std::fs::read_to_string(directory.join(&file))?)?;
        if value["schemaVersion"] == REGISTRY_V2_SCHEMA_VERSION {
            validate_registry_v2(&value).map_err(|e| Error(e.message))?;
            registries.push(NamedRegistry {
                name: file.trim_end_matches(".json").to_owned(),
                registry: value,
            });
        }
    }
    Ok(registries)
}

fn load_lock(path: &Path) -> Result<Value> {
    let text = match std::fs::read_to_string(path) {
        Ok(text) => text,
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => {
            return Ok(json!({ "schemaVersion": SOURCE_LOCK_SCHEMA, "sources": {} }));
        }
        Err(error) => return Err(error.into()),
    };
    let lock: Value = serde_json::from_str(&text)?;
    if lock["schemaVersion"] != SOURCE_LOCK_SCHEMA {
        let found = lock
            .get("schemaVersion")
            .map_or_else(|| "undefined".to_owned(), show);
        return Err(Error(format!("Unsupported source lock: {found}")));
    }
    Ok(lock)
}

/// `check-sources [--out FILE] [--summary FILE] [--update-lock] [--fail-on LIST] [--open-issues] [--propose-pr]`.
pub fn main(arguments: &[String]) -> Result<u8> {
    let mut options: HashMap<&str, &str> = HashMap::new();
    let mut flags: Vec<&str> = Vec::new();
    let mut rest = arguments.iter().map(String::as_str);
    while let Some(argument) = rest.next() {
        if !argument.starts_with("--") {
            return Err(Error(format!("Unexpected argument \"{argument}\".")));
        }
        if [
            "--update-lock",
            "--open-issues",
            "--dry-run",
            "--propose-pr",
        ]
        .contains(&argument)
        {
            flags.push(argument);
        } else {
            let value = rest
                .next()
                .ok_or_else(|| Error(format!("{argument} needs a value.")))?;
            options.insert(argument, value);
        }
    }
    let directory = Path::new(options.get("--registry-dir").copied().unwrap_or("registry"));
    let lock_path = options.get("--lock").map_or_else(
        || directory.join("sources.lock.json"),
        |p| Path::new(p).to_owned(),
    );
    let fail_on: Vec<String> = options
        .get("--fail-on")
        .copied()
        .unwrap_or_default()
        .split(',')
        .filter(|c| !c.is_empty())
        .map(str::to_owned)
        .collect();
    const CATEGORIES: [&str; 6] = [
        "stale",
        "changed",
        "unreachable",
        "date-missing",
        "date-changed",
        "archived-only",
    ];
    if let Some(unknown) = fail_on.iter().find(|c| !CATEGORIES.contains(&c.as_str())) {
        return Err(Error(format!("Unknown --fail-on category \"{unknown}\".")));
    }
    let now = match options.get("--now") {
        // `new Date(text)` for a day or a full timestamp.
        Some(value) => DateTime::parse_from_rfc3339(value)
            .map(|d| d.to_utc())
            .ok()
            .or_else(|| {
                let day = value.parse::<chrono::NaiveDate>().ok()?;
                Some(day.and_hms_opt(0, 0, 0)?.and_utc())
            })
            .ok_or_else(|| Error::new("Invalid time value"))?,
        None => Utc::now(),
    };
    let number = |name: &str, fallback: u64| {
        options
            .get(name)
            .map_or(fallback, |v| v.parse().unwrap_or(fallback))
    };
    let mut lock = load_lock(&lock_path)?;
    let fetch = Fetch {
        timeout: Duration::from_millis(number("--timeout", 15_000)),
        include_snippet: true,
        ..Fetch::default()
    };
    let observe = |address: &str| {
        fetch_observation(address, &fetch).unwrap_or_else(|error| SourceObservation {
            error: Some(error.0),
            ..SourceObservation::default()
        })
    };
    let (report, observations) = check_sources(
        &load_registries(directory)?,
        &lock,
        now,
        &observe,
        Some(number("--concurrency", 4) as usize),
    )?;
    if let Some(out) = options.get("--out") {
        output::write_file(Path::new(out), output::json_text(&report)?)?;
    }
    let summary = render_summary(&report);
    match options.get("--summary") {
        Some(path) => {
            use std::io::Write as _;
            std::fs::OpenOptions::new()
                .append(true)
                .create(true)
                .open(path)?
                .write_all(summary.as_bytes())?;
        }
        None => print!("{summary}"),
    }
    if flags.contains(&"--update-lock") {
        let updated = updated_lock(&lock, &observations, now, Some(&report));
        output::write_file(&lock_path, output::json_text(&updated)?)?;
        println!("Updated {}", lock_path.display());
    }
    let repo = options.get("--repo").copied();
    let dry_run = flags.contains(&"--dry-run");
    if flags.contains(&"--open-issues") {
        let result = open_dead_source_issues(
            &report,
            &GitHubRunner,
            IssueOptions {
                max_open: number("--max-open-issues", 10) as usize,
                repo,
                dry_run,
                lock: Some(&mut lock),
                now,
            },
        )?;
        println!(
            "Opened {}, updated {}, closed {} dead source issues ({} skipped)",
            result.opened.len(),
            result.updated.len(),
            result.closed.len(),
            result.skipped.len()
        );
    }
    if flags.contains(&"--propose-pr") {
        let (_, message) = propose_date_bumps(
            &report,
            &lock,
            &observations,
            now,
            &lock_path,
            dry_run,
            repo,
        )?;
        println!("{message}");
    }
    let failing = failing_categories(&report, &fail_on);
    if !failing.is_empty() {
        eprintln!("Needs review: {}", failing.join(", "));
    }
    Ok(u8::from(!failing.is_empty()))
}
