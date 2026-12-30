//! Ported from `src/diff.ts`.

use std::path::Path;
use std::sync::LazyLock;

use indexmap::{IndexMap, IndexSet};
use regex::Regex;
use serde_json::{Map, Value, json};

use crate::cache_paths::default_cache_directory;
use crate::cli::format::color::{create_colors, is_color_supported};
use crate::data::load::BUNDLED_ECOSYSTEMS;
use crate::data::loader::DataLoader;
use crate::data_bundle::{gunzip, is_gzip};
use crate::data_release_log::verify_release_log;
use crate::data_source::{
    ActiveData, BUNDLE_FILE, DataSourceOptions, cached_bundle_directory, resolve_active_data_sync,
};
use crate::data_update::types::DataUpdateOptions;
use crate::errors::{EbbError, EbbErrorCode};
use crate::purl::js_cmp;
use crate::registry::{day_number, js_entries, js_string};

pub const DATA_DIFF_SCHEMA_VERSION: &str = "ebb.data-diff.v1";

/// TypeScript's `DiffError`. As a subclass of `EbbError`, its message gets no documentation link.
fn diff_error(message: String) -> EbbError {
    EbbError::plain(EbbErrorCode::DataUnavailable, message)
}

fn text<'a>(value: &'a Value, key: &str) -> &'a str {
    value[key].as_str().unwrap_or_default()
}

fn list<'a>(value: &'a Value, key: &str) -> &'a [Value] {
    value[key].as_array().map_or(&[][..], Vec::as_slice)
}

/// `rule[key] ?? null`.
fn or_null<'a>(rule: &'a Value, key: &str) -> &'a Value {
    rule.get(key).unwrap_or(&Value::Null)
}

fn or_word(value: Option<&Value>, word: &str) -> String {
    match value {
        None | Some(Value::Null) => word.to_owned(),
        some => js_string(some),
    }
}

/// One change; an `undefined` side or description is left out, as `JSON.stringify` does.
fn change(
    field: &str,
    from: Option<&Value>,
    to: Option<&Value>,
    shift: Option<i64>,
    description: Option<String>,
) -> Value {
    let mut change = Map::new();
    change.insert("field".into(), field.into());
    for (key, value) in [("from", from), ("to", to)] {
        if let Some(value) = value {
            change.insert(key.into(), value.clone());
        }
    }
    if let Some(shift) = shift {
        change.insert("shiftDays".into(), shift.into());
    }
    if let Some(description) = description {
        change.insert("description".into(), description.into());
    }
    change.into()
}

fn compare_rule_fields(from: &Value, to: &Value) -> Vec<Value> {
    let mut changes = Vec::new();

    let (before, after) = (or_null(from, "deadline"), or_null(to, "deadline"));
    if before != after {
        let day = |value: &Value| day_number(value.as_str().filter(|day| !day.is_empty())?);
        let shift = day(before).zip(day(after)).map(|(a, b)| b - a);
        let (old, new) = (or_word(Some(before), "none"), or_word(Some(after), "none"));
        let description = match shift {
            Some(days) if days > 0 => format!("deadline extended by {days} days ({old} → {new})"),
            Some(days) => format!("deadline advanced by {} days ({old} → {new})", days.abs()),
            None => format!("deadline changed: {old} → {new}"),
        };
        changes.push(change(
            "deadline",
            Some(before),
            Some(after),
            shift,
            Some(description),
        ));
    }

    for (field, noun) in [
        ("event", "event"),
        ("vers", "version range"),
        ("severity", "severity"),
    ] {
        let (before, after) = (from.get(field), to.get(field));
        if before != after {
            let description = format!(
                "{noun} changed from {} to {}",
                js_string(before),
                js_string(after)
            );
            changes.push(change(field, before, after, None, Some(description)));
        }
    }

    let (before, after) = (or_null(from, "replacement"), or_null(to, "replacement"));
    if before != after {
        let description = format!(
            "replacement changed from {} to {}",
            or_word(Some(before), "none"),
            or_word(Some(after), "none")
        );
        changes.push(change(
            "replacement",
            Some(before),
            Some(after),
            None,
            Some(description),
        ));
    }

    if from.get("title") != to.get("title") {
        changes.push(change(
            "title",
            from.get("title"),
            to.get("title"),
            None,
            None,
        ));
    }
    let (before, after) = (or_null(from, "summary"), or_null(to, "summary"));
    if before != after {
        changes.push(change("summary", Some(before), Some(after), None, None));
    }

    let urls = |rule: &Value| {
        let mut urls: Vec<String> = list(rule, "sources")
            .iter()
            .map(|source| js_string(source.get("url")))
            .collect();
        urls.sort_by(|a, b| js_cmp(a, b));
        urls
    };
    let (before, after) = (urls(from), urls(to));
    if before != after {
        let missing = |from: &[String], other: &[String]| {
            from.iter().filter(|url| !other.contains(url)).count()
        };
        let description = format!(
            "sources updated (+{}, -{})",
            missing(&after, &before),
            missing(&before, &after)
        );
        changes.push(change(
            "sources",
            Some(&json!(before)),
            Some(&json!(after)),
            None,
            Some(description),
        ));
    }

    let (before, after) = (from.get("provenance"), to.get("provenance"));
    let part = |provenance: Option<&Value>, key: &str| provenance.and_then(|p| p.get(key)).cloned();
    if part(before, "reviewer") != part(after, "reviewer")
        || part(before, "reviewedAt") != part(after, "reviewedAt")
    {
        let word = |provenance, key, word| or_word(part(provenance, key).as_ref(), word);
        let description = format!(
            "review updated: {} ({}) → {} ({})",
            word(before, "reviewer", "none"),
            word(before, "reviewedAt", "unreviewed"),
            word(after, "reviewer", "none"),
            word(after, "reviewedAt", "unreviewed")
        );
        changes.push(change("provenance", before, after, None, Some(description)));
    }

    changes
}

#[derive(Default)]
pub struct DiffRulesOptions<'a> {
    pub from_label: Option<&'a str>,
    pub to_label: Option<&'a str>,
    pub ecosystem: Option<&'a [String]>,
}

#[derive(Clone, Copy, Default)]
struct Tally {
    added: usize,
    changed: usize,
    removed: usize,
    renamed: usize,
}

/// Compares two sets of rules in memory.
pub fn diff_rules(from_rules: &[Value], to_rules: &[Value], options: &DiffRulesOptions) -> Value {
    let filtered = |rules: &[Value]| -> Vec<Value> {
        rules
            .iter()
            .filter(|rule| {
                options
                    .ecosystem
                    .is_none_or(|names| names.iter().any(|name| rule["ecosystem"] == name.as_str()))
            })
            .cloned()
            .collect()
    };
    let from_list = filtered(from_rules);
    let to_list = filtered(to_rules);
    let by_id = |rules: &[Value]| -> IndexMap<String, Value> {
        rules
            .iter()
            .map(|rule| (js_string(rule.get("id")), rule.clone()))
            .collect()
    };
    let from_map = by_id(&from_list);
    let to_map = by_id(&to_list);

    let mut potential_added = Vec::new();
    let mut changed = Vec::new();
    for (id, to) in &to_map {
        let Some(from) = from_map.get(id) else {
            potential_added.push(to);
            continue;
        };
        let changes = compare_rule_fields(from, to);
        if !changes.is_empty() {
            changed.push(json!({
                "id": id,
                "ecosystem": to["ecosystem"],
                "purl": to["purl"],
                "title": to["title"],
                "changes": changes,
                "fromRule": from,
                "toRule": to,
            }));
        }
    }
    let potential_removed: Vec<&Value> = from_map
        .iter()
        .filter(|(id, _)| !to_map.contains_key(*id))
        .map(|(_, rule)| rule)
        .collect();

    // Renames: an explicit former id, or the same purl, event and ecosystem.
    let mut added: Vec<&Value> = Vec::new();
    let mut renamed = Vec::new();
    let mut handled = IndexSet::new();
    for to in potential_added {
        let former = to
            .get("renamedFrom")
            .filter(|value| !value.is_null())
            .or_else(|| to.get("x-renamed-from"))
            .and_then(Value::as_str)
            .filter(|id| !id.is_empty());
        let free = |handled: &IndexSet<String>, rule: &Value| {
            !handled.contains(&js_string(rule.get("id")))
        };
        let matched = former
            .and_then(|id| {
                potential_removed
                    .iter()
                    .find(|rule| rule["id"] == id && free(&handled, rule))
            })
            .or_else(|| {
                potential_removed.iter().find(|rule| {
                    free(&handled, rule)
                        && ["purl", "event", "ecosystem"]
                            .iter()
                            .all(|key| rule.get(*key) == to.get(*key))
                })
            })
            .copied();
        let Some(from) = matched else {
            added.push(to);
            continue;
        };
        handled.insert(js_string(from.get("id")));
        renamed.push(json!({
            "fromId": from["id"],
            "toId": to["id"],
            "ecosystem": to["ecosystem"],
            "purl": to["purl"],
            "changes": compare_rule_fields(from, to),
            "fromRule": from,
            "toRule": to,
        }));
    }
    let removed: Vec<&Value> = potential_removed
        .into_iter()
        .filter(|rule| !handled.contains(&js_string(rule.get("id"))))
        .collect();

    let mut by_ecosystem: IndexMap<String, Tally> = IndexMap::new();
    let mut by_event: IndexMap<String, Tally> = IndexMap::new();
    fn tally<'a>(map: &'a mut IndexMap<String, Tally>, key: Option<&Value>) -> &'a mut Tally {
        map.entry(js_string(key)).or_default()
    }
    for rule in &added {
        tally(&mut by_ecosystem, rule.get("ecosystem")).added += 1;
        tally(&mut by_event, rule.get("event")).added += 1;
    }
    for entry in &changed {
        tally(&mut by_ecosystem, entry.get("ecosystem")).changed += 1;
        tally(&mut by_event, entry["toRule"].get("event")).changed += 1;
    }
    for rule in &removed {
        tally(&mut by_ecosystem, rule.get("ecosystem")).removed += 1;
        tally(&mut by_event, rule.get("event")).removed += 1;
    }
    for entry in &renamed {
        tally(&mut by_ecosystem, entry.get("ecosystem")).renamed += 1;
    }
    let ecosystems: Map<String, Value> = by_ecosystem
        .into_iter()
        .map(|(name, t)| {
            let counts = json!({ "added": t.added, "changed": t.changed, "removed": t.removed, "renamed": t.renamed });
            (name, counts)
        })
        .collect();
    let events: Map<String, Value> = by_event
        .into_iter()
        .map(|(name, t)| {
            let counts = json!({ "added": t.added, "changed": t.changed, "removed": t.removed });
            (name, counts)
        })
        .collect();
    let summary = json!({
        "totalFrom": from_list.len(),
        "totalTo": to_list.len(),
        "added": added.len(),
        "changed": changed.len(),
        "removed": removed.len(),
        "renamed": renamed.len(),
        "byEcosystem": ecosystems,
        "byEvent": events,
    });
    json!({
        "schemaVersion": DATA_DIFF_SCHEMA_VERSION,
        "from": { "description": options.from_label.unwrap_or("source data") },
        "to": { "description": options.to_label.unwrap_or("target data") },
        "summary": summary,
        "added": added,
        "changed": changed,
        "removed": removed,
        "renamed": renamed,
    })
}

#[derive(Clone, Default)]
pub struct DiffOptions {
    pub source: DataSourceOptions,
    pub ecosystem: Option<Vec<String>>,
    pub since: Option<String>,
    /// Download a released version that is not in the cache.
    pub fetch: bool,
}

struct ResolvedTarget {
    description: String,
    version: Option<Value>,
    rules: Vec<Value>,
}

fn with_id(rules: &Value) -> impl Iterator<Item = &Value> {
    rules
        .as_array()
        .into_iter()
        .flatten()
        .filter(|rule| rule["id"].is_string())
}

fn rules_from_files(files: &Value) -> Vec<Value> {
    let Some(files) = files.as_object() else {
        return Vec::new();
    };
    js_entries(files)
        .into_iter()
        .filter(|(path, _)| {
            path.starts_with("registry/")
                && path.ends_with(".json")
                && !path.ends_with("-shas.json")
        })
        .flat_map(|(_, file)| with_id(&file["rules"]).cloned())
        .collect()
}

fn rules_from_data(active: &ActiveData) -> Vec<Value> {
    let mut rules = Vec::new();
    for ecosystem in BUNDLED_ECOSYSTEMS {
        // An ecosystem that is not in this data is skipped.
        if let Ok(registry) = active.read(&format!("registry/{ecosystem}.json")) {
            rules.extend(with_id(&registry["rules"]).cloned());
        }
    }
    rules
}

fn check_bundle_format(target: &Value) -> Result<(), EbbError> {
    match target["manifest"].get("schemaVersion") {
        Some(version) if version != "ebb.data-bundle.v2" => Err(diff_error(format!(
            "Unsupported bundle format: {}",
            js_string(Some(version))
        ))),
        _ => Ok(()),
    }
}

/// `manifest?.version`, and it as a label when it is truthy.
fn manifest_version(target: &Value) -> (Option<Value>, Option<String>) {
    let version = target["manifest"].get("version").cloned();
    let label = version
        .as_ref()
        .filter(|v| !v.is_null() && **v != "" && **v != false && **v != 0)
        .map(|v| js_string(Some(v)));
    (version, label)
}

/// A bundle file, gzipped or not.
fn read_bundle(path: &Path) -> Result<Value, EbbError> {
    let raw = std::fs::read(path)?;
    let bytes = if is_gzip(&raw) { gunzip(&raw)? } else { raw };
    serde_json::from_str(&String::from_utf8_lossy(&bytes))
        .map_err(|error| EbbError::plain(EbbErrorCode::Internal, error.to_string()))
}

fn has_files(parsed: &Value) -> bool {
    parsed["files"].is_object() || parsed["files"].is_array()
}

/// The rules of a cached version; `None` when its bundle names no files.
fn cached_version(path: &Path) -> Result<Option<Vec<Value>>, EbbError> {
    let parsed = read_bundle(path)?;
    check_bundle_format(&parsed)?;
    Ok(has_files(&parsed).then(|| rules_from_files(&parsed["files"])))
}

/// Whether a failure is TypeScript's `DiffError`.
fn is_diff_error(error: &EbbError) -> bool {
    error.message.starts_with("Unsupported bundle format: ")
}

fn resolve_string(target: &str, options: &DiffOptions) -> Result<Option<ResolvedTarget>, EbbError> {
    let pinned = |pin: Option<&str>| {
        let mut source = options.source.clone();
        if let Some(pin) = pin {
            source.pinned_version = Some(pin.to_owned());
        }
        resolve_active_data_sync(&source)
    };
    let found = |description: String, version: Option<&str>, rules: Vec<Value>| {
        Ok(Some(ResolvedTarget {
            description,
            version: version.map(Value::from),
            rules,
        }))
    };
    if target == "active" || target == "bundled" {
        let active = pinned((target == "bundled").then_some("bundled"))?;
        let version = active.info.version.clone();
        let description = if target == "active" {
            format!("active ({}: {version})", active.info.source)
        } else {
            format!("bundled ({version})")
        };
        return found(description, Some(&version), rules_from_data(&active));
    }

    static DAY: LazyLock<Regex> =
        LazyLock::new(|| Regex::new(r"^[0-9]{4}-[0-9]{2}-[0-9]{2}$").expect("a constant pattern"));
    if DAY.is_match(target) {
        let mut rules = rules_from_data(&pinned(None)?);
        rules.retain(|rule| {
            let provenance = &rule["provenance"];
            let observed = provenance
                .get("observedAt")
                .filter(|day| !day.is_null())
                .or_else(|| provenance.get("reviewedAt"))
                .and_then(Value::as_str);
            observed.is_none_or(|day| day.is_empty() || js_cmp(day, target).is_le())
        });
        return found(format!("as of {target}"), None, rules);
    }

    if target.starts_with(['.', '/', '~'])
        || target.ends_with(".json")
        || target.ends_with(".json.gz")
        || Path::new(target).exists()
    {
        let read = read_bundle(Path::new(target)).and_then(|parsed| {
            check_bundle_format(&parsed)?;
            Ok(parsed)
        });
        let parsed = read.map_err(|error| {
            diff_error(format!(
                "Could not read bundle file \"{target}\": {}",
                error.message
            ))
        })?;
        if has_files(&parsed) {
            let (version, label) = manifest_version(&parsed);
            let description = match label {
                Some(label) => format!("file {target} ({label})"),
                None => format!("file {target}"),
            };
            return Ok(Some(ResolvedTarget {
                description,
                version,
                rules: rules_from_files(&parsed["files"]),
            }));
        }
        if let Some(rules) = parsed["rules"].as_array() {
            return found(format!("file {target}"), None, rules.clone());
        }
    }

    // A version in the cache, or the bundled one.
    let cache = options
        .source
        .cache_directory
        .clone()
        .unwrap_or_else(default_cache_directory);
    let directory = cached_bundle_directory(&cache, target);
    let path = directory.join(BUNDLE_FILE);
    match cached_version(&path) {
        Ok(Some(rules)) => found(format!("cached version {target}"), Some(target), rules),
        Ok(None) => Ok(None),
        Err(error) if is_diff_error(&error) => Err(error),
        Err(_) => {
            let bundled = pinned(Some("bundled"))?;
            if bundled.info.version == target {
                return found(
                    format!("bundled ({target})"),
                    Some(target),
                    rules_from_data(&bundled),
                );
            }
            if options.fetch {
                crate::data_update::update(&DataUpdateOptions {
                    version: Some(target.to_owned()),
                    source: DataSourceOptions {
                        cache_directory: Some(cache.clone()),
                        ..DataSourceOptions::default()
                    },
                    ..DataUpdateOptions::default()
                })?;
                match cached_version(&path) {
                    Ok(Some(rules)) => {
                        return found(format!("downloaded version {target}"), Some(target), rules);
                    }
                    Err(error) if is_diff_error(&error) => return Err(error),
                    _ => {}
                }
            }
            Err(diff_error(format!(
                "Data version \"{target}\" was not found in cache ({}) or bundled releases.",
                directory.display()
            )))
        }
    }
}

/// A string names data; an array is a list of rules; an object is a bundle or `{ rules }`.
fn resolve_target(
    target: Option<&Value>,
    default_name: &str,
    options: &DiffOptions,
) -> Result<ResolvedTarget, EbbError> {
    let default = Value::from(default_name);
    let target = target.filter(|value| !value.is_null()).unwrap_or(&default);
    match target {
        Value::Array(rules) => {
            return Ok(ResolvedTarget {
                description: "custom rules".to_owned(),
                version: None,
                rules: rules.clone(),
            });
        }
        Value::Object(fields) => {
            check_bundle_format(target)?;
            let (version, label) = manifest_version(target);
            if let Some(rules) = target["rules"].as_array() {
                return Ok(ResolvedTarget {
                    description: label
                        .map_or_else(|| "custom rules".to_owned(), |v| format!("rules ({v})")),
                    version,
                    rules: rules.clone(),
                });
            }
            if fields.contains_key("files") {
                return Ok(ResolvedTarget {
                    description: label
                        .map_or_else(|| "bundle object".to_owned(), |v| format!("bundle {v}")),
                    version,
                    rules: rules_from_files(&target["files"]),
                });
            }
        }
        Value::String(name) => {
            if let Some(found) = resolve_string(name, options)? {
                return Ok(found);
            }
        }
        _ => {}
    }
    Err(diff_error(format!(
        "Unsupported diff target: {}",
        js_string(Some(target))
    )))
}

fn require_logged_version(since: &str, options: &DiffOptions) -> Result<(), EbbError> {
    let cache = options
        .source
        .cache_directory
        .clone()
        .unwrap_or_else(default_cache_directory);
    let log = Path::new(&cache).join("data").join("release-log.jsonl");
    if !log.exists() {
        return Err(diff_error(format!(
            "Version \"{since}\" is not in the data release log (no local log found)."
        )));
    }
    let text = std::fs::read(&log)
        .map_err(|error| diff_error(format!("Could not read release log: {error}")))?;
    let entries = verify_release_log(&String::from_utf8_lossy(&text))?;
    if !entries.iter().any(|entry| entry["version"] == since) {
        return Err(diff_error(format!(
            "Version \"{since}\" is not in the data release log."
        )));
    }
    Ok(())
}

/// Compares two data versions, bundle files, days or rule sets. A released version may be downloaded.
pub fn diff(
    from: Option<&Value>,
    to: Option<&Value>,
    options: &DiffOptions,
) -> Result<Value, EbbError> {
    let since = options.since.as_deref().filter(|since| !since.is_empty());
    let since_value = since.map(Value::from);
    if let Some(since) = since {
        require_logged_version(since, options)?;
    }
    let from = since_value.as_ref().or(from);
    let from = resolve_target(from, "bundled", options)?;
    let to = resolve_target(to, "active", options)?;
    let mut result = diff_rules(
        &from.rules,
        &to.rules,
        &DiffRulesOptions {
            ecosystem: options.ecosystem.as_deref(),
            ..DiffRulesOptions::default()
        },
    );
    for (key, target) in [("from", from), ("to", to)] {
        let mut label = json!({ "description": target.description });
        if let Some(version) = target.version {
            label["version"] = version;
        }
        result[key] = label;
    }
    Ok(result)
}

fn unchanged(summary: &Value) -> bool {
    ["added", "changed", "removed", "renamed"]
        .iter()
        .all(|key| summary[*key] == 0)
}

fn description(change: &Value) -> String {
    match change["description"].as_str() {
        Some(description) => description.to_owned(),
        None => format!(
            "{} → {}",
            js_string(change.get("from")),
            js_string(change.get("to"))
        ),
    }
}

fn field(value: &Value, key: &str) -> String {
    js_string(value.get(key))
}

/// Markdown for release notes and documentation.
pub fn format_diff_markdown(result: &Value) -> String {
    let summary = &result["summary"];
    let (added, changed) = (list(result, "added"), list(result, "changed"));
    let (removed, renamed) = (list(result, "removed"), list(result, "renamed"));
    let mut lines = vec![
        "# Ebb Lifecycle Data Diff".to_owned(),
        String::new(),
        format!("**From:** {}", field(&result["from"], "description")),
        format!("**To:** {}", field(&result["to"], "description")),
        String::new(),
        format!(
            "**Summary:** {} added, {} changed, {} removed, {} renamed ({} → {} total rules).",
            field(summary, "added"),
            field(summary, "changed"),
            field(summary, "removed"),
            field(summary, "renamed"),
            field(summary, "totalFrom"),
            field(summary, "totalTo")
        ),
        String::new(),
    ];
    if !added.is_empty() {
        lines.extend([format!("### Added Rules ({})", added.len()), String::new()]);
        let mut ecosystems: IndexMap<String, Vec<&Value>> = IndexMap::new();
        for rule in added {
            ecosystems
                .entry(field(rule, "ecosystem"))
                .or_default()
                .push(rule);
        }
        for (ecosystem, rules) in ecosystems {
            lines.push(format!("#### {ecosystem}"));
            for rule in rules {
                let optional = |key: &str| Some(text(rule, key)).filter(|value| !value.is_empty());
                let deadline =
                    optional("deadline").map_or_else(String::new, |d| format!(" (deadline: {d})"));
                let replacement = optional("replacement")
                    .map_or_else(String::new, |r| format!(" → replacement: `{r}`"));
                lines.push(format!(
                    "- `{}`: **{}** [`{}`, {}]{deadline}{replacement}",
                    field(rule, "id"),
                    field(rule, "title"),
                    field(rule, "vers"),
                    field(rule, "event")
                ));
            }
            lines.push(String::new());
        }
    }
    if !changed.is_empty() {
        lines.extend([
            format!("### Changed Rules ({})", changed.len()),
            String::new(),
        ]);
        for entry in changed {
            lines.push(format!(
                "- `{}` ({}): **{}**",
                field(entry, "id"),
                field(entry, "ecosystem"),
                field(entry, "title")
            ));
            for change in list(entry, "changes") {
                lines.push(format!(
                    "  - **{}**: {}",
                    field(change, "field"),
                    description(change)
                ));
            }
        }
        lines.push(String::new());
    }
    if !renamed.is_empty() {
        lines.extend([
            format!("### Renamed Rules ({})", renamed.len()),
            String::new(),
        ]);
        for entry in renamed {
            lines.push(format!(
                "- `{}` → `{}` ({}): **{}**",
                field(entry, "fromId"),
                field(entry, "toId"),
                field(entry, "ecosystem"),
                field(&entry["toRule"], "title")
            ));
        }
        lines.push(String::new());
    }
    if !removed.is_empty() {
        lines.extend([
            format!("### Removed Rules ({})", removed.len()),
            String::new(),
        ]);
        for rule in removed {
            lines.push(format!(
                "- `{}` ({}): **{}**",
                field(rule, "id"),
                field(rule, "ecosystem"),
                field(rule, "title")
            ));
        }
        lines.push(String::new());
    }
    if unchanged(summary) {
        lines.extend(["No changes between versions.".to_owned(), String::new()]);
    }
    format!("{}\n", lines.join("\n").trim_end())
}

/// Colored text for the CLI. `color` defaults to what the terminal supports.
pub fn format_diff_text(result: &Value, color: Option<bool>) -> String {
    let c = create_colors(color.unwrap_or_else(|| is_color_supported(false, false)));
    let summary = &result["summary"];
    let (added, changed) = (list(result, "added"), list(result, "changed"));
    let (removed, renamed) = (list(result, "removed"), list(result, "renamed"));
    let mut lines = vec![
        format!(
            "ebb diff: {} → {}",
            field(&result["from"], "description"),
            field(&result["to"], "description")
        ),
        format!(
            "Summary: {} added, {} changed, {} removed, {} renamed ({} → {} total rules)",
            c.green(&format!("+{}", field(summary, "added"))),
            c.yellow(&format!("~{}", field(summary, "changed"))),
            c.red(&format!("-{}", field(summary, "removed"))),
            c.cyan(&format!("→{}", field(summary, "renamed"))),
            field(summary, "totalFrom"),
            field(summary, "totalTo")
        ),
        String::new(),
    ];
    if !added.is_empty() {
        lines.push(c.green(&format!("Added ({}):", added.len())));
        for rule in added {
            let deadline = text(rule, "deadline");
            let deadline = if deadline.is_empty() {
                String::new()
            } else {
                format!(" (deadline: {deadline})")
            };
            lines.push(format!(
                "  {} {} ({}) [{}]{deadline}",
                c.green("+"),
                c.bold(&field(rule, "id")),
                field(rule, "ecosystem"),
                field(rule, "event")
            ));
        }
        lines.push(String::new());
    }
    if !changed.is_empty() {
        lines.push(c.yellow(&format!("Changed ({}):", changed.len())));
        for entry in changed {
            lines.push(format!(
                "  {} {} ({})",
                c.yellow("~"),
                c.bold(&field(entry, "id")),
                field(entry, "ecosystem")
            ));
            for change in list(entry, "changes") {
                lines.push(format!(
                    "    {}: {}",
                    c.dim(&field(change, "field")),
                    description(change)
                ));
            }
        }
        lines.push(String::new());
    }
    if !renamed.is_empty() {
        lines.push(c.cyan(&format!("Renamed ({}):", renamed.len())));
        for entry in renamed {
            lines.push(format!(
                "  {} {} → {} ({})",
                c.cyan("→"),
                field(entry, "fromId"),
                c.bold(&field(entry, "toId")),
                field(entry, "ecosystem")
            ));
        }
        lines.push(String::new());
    }
    if !removed.is_empty() {
        lines.push(c.red(&format!("Removed ({}):", removed.len())));
        for rule in removed {
            lines.push(format!(
                "  {} {} ({})",
                c.red("-"),
                field(rule, "id"),
                field(rule, "ecosystem")
            ));
        }
        lines.push(String::new());
    }
    if unchanged(summary) {
        lines.push("No changes between versions.".to_owned());
    }
    lines.join("\n").trim_end().to_owned()
}
