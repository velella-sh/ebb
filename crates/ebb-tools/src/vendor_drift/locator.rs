//! Ported from `tools/vendor-drift/locator.ts`.

use crate::js;
use crate::{Error, Result};
use indexmap::IndexMap;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::{HashMap, HashSet};
use velella_ebb::validate::js::url;

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Target {
    pub rule_id: String,
    pub line: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub release_line: Option<String>,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(
    tag = "kind",
    rename_all = "kebab-case",
    rename_all_fields = "camelCase"
)]
pub enum Selector {
    JsonPointer {
        pointer: String,
    },
    HtmlTable {
        line_header: String,
        date_header: String,
        #[serde(skip_serializing_if = "Option::is_none")]
        date_format: Option<String>,
    },
    TextNear {
        pattern: String,
        #[serde(skip_serializing_if = "Option::is_none")]
        required_text: Option<String>,
        #[serde(skip_serializing_if = "Option::is_none")]
        policy_source: Option<String>,
    },
    #[serde(other)]
    Unknown,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Locator {
    #[serde(flatten)]
    pub selector: Selector,
    pub targets: Vec<Target>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub claim_only: Option<bool>,
}

pub type Locators = IndexMap<String, Vec<Locator>>;

/// Date monitoring ignores selectors used only to replay undated lifecycle claims.
pub fn date_locators(locators: &Locators) -> Locators {
    locators
        .iter()
        .map(|(url, selectors)| {
            let dated: Vec<Locator> = selectors
                .iter()
                .filter(|selector| selector.claim_only != Some(true))
                .cloned()
                .collect();
            (url.clone(), dated)
        })
        .filter(|(_, selectors)| !selectors.is_empty())
        .collect()
}

fn text<'a>(value: &'a Value, key: &str) -> &'a str {
    value[key].as_str().unwrap_or_default()
}

fn sources(rule: &Value) -> impl Iterator<Item = &Value> {
    rule["sources"].as_array().into_iter().flatten()
}

fn cites(rule: &Value, address: &str) -> bool {
    sources(rule).any(|source| source["url"] == address)
}

fn https(address: &str) -> Result<bool> {
    let parsed = url(address).ok_or_else(|| Error::new("Invalid URL"))?;
    Ok(parsed.protocol == "https:" && parsed.username.is_empty() && parsed.password.is_empty())
}

/// Refuses locators that do not point at evidence their rules cite.
pub fn validate_locators(locators: &Locators, rules: &[Value]) -> Result<()> {
    let by_id: HashMap<&str, &Value> = rules.iter().map(|rule| (text(rule, "id"), rule)).collect();
    for rule in rules {
        let Some(line_sources) = rule["x-release-line-sources"].as_object() else {
            continue;
        };
        let lines: Vec<&String> = rule["releaseLineDeadlines"]
            .as_object()
            .map(|lines| lines.keys().collect())
            .unwrap_or_default();
        if lines.is_empty()
            || line_sources.len() != lines.len()
            || lines.iter().any(|line| {
                !line_sources
                    .get(*line)
                    .and_then(Value::as_str)
                    .is_some_and(|address| cites(rule, address))
            })
        {
            return Err(Error(format!(
                "{} must map every dated release line to a cited source",
                text(rule, "id")
            )));
        }
    }
    for (address, selectors) in locators {
        if !https(address)? {
            return Err(Error(format!("Invalid source URL {address}")));
        }
        let mut seen = HashSet::new();
        for locator in selectors {
            match &locator.selector {
                Selector::JsonPointer { pointer } => {
                    if !pointer.starts_with('/') || !pointer.contains("{line}") {
                        return Err(Error(format!("Invalid pointer for {address}")));
                    }
                }
                Selector::HtmlTable {
                    line_header,
                    date_header,
                    ..
                } => {
                    if line_header.is_empty()
                        || date_header.is_empty()
                        || line_header == date_header
                    {
                        return Err(Error(format!("Invalid columns for {address}")));
                    }
                }
                Selector::TextNear { pattern, .. } => {
                    if !pattern.contains("{line}") {
                        return Err(Error(format!("Missing line marker for {address}")));
                    }
                    js::try_re(&pattern.replace("{line}", "test"), "i").map_err(Error)?;
                }
                Selector::Unknown => {
                    return Err(Error(format!("Unknown selector for {address}")));
                }
            }
            if locator.targets.is_empty() {
                return Err(Error(format!("Empty selector for {address}")));
            }
            for target in &locator.targets {
                let Some(rule) = by_id.get(target.rule_id.as_str()) else {
                    return Err(Error(format!("Unknown rule {}", target.rule_id)));
                };
                let id = text(rule, "id");
                if !sources(rule).any(|evidence| {
                    evidence["url"] == address.as_str()
                        || evidence["archiveUrl"] == address.as_str()
                }) {
                    return Err(Error(format!("{id} does not cite {address}")));
                }
                if let Selector::TextNear {
                    required_text,
                    policy_source: Some(policy),
                    ..
                } = &locator.selector
                    && !policy.is_empty()
                    && (!https(policy)?
                        || required_text.as_deref().is_none_or(str::is_empty)
                        || !cites(rule, policy))
                {
                    return Err(Error(format!(
                        "{id} is missing the cited support policy: {policy}"
                    )));
                }
                let release_line = target.release_line.as_deref();
                if let Some(line_sources) = rule["x-release-line-sources"].as_object()
                    && release_line
                        .and_then(|line| line_sources.get(line))
                        .is_none_or(|source| source != address.as_str())
                {
                    return Err(Error(format!(
                        "{id} release line {} is assigned to another source",
                        release_line.unwrap_or("undefined")
                    )));
                }
                if js::trim(&target.line).is_empty() {
                    return Err(Error(format!("Missing source line for {id}")));
                }
                let key = format!("{id}:{}", release_line.unwrap_or_default());
                if !seen.insert(key.clone()) {
                    return Err(Error(format!("Duplicate locator for {key} on {address}")));
                }
            }
        }
    }
    Ok(())
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Coverage {
    pub dated_rules: usize,
    pub watched_rules: Vec<String>,
    pub missing_targets: Vec<String>,
}

fn truthy(value: &Value) -> bool {
    !matches!(value, Value::Null | Value::Bool(false)) && value != ""
}

/// Which dated rules the locators watch, and which targets are missing.
pub fn dated_coverage(locators: &Locators, rules: &[Value]) -> Coverage {
    let dated: Vec<&Value> = rules
        .iter()
        .filter(|rule| truthy(&rule["deadline"]) || truthy(&rule["releaseLineDeadlines"]))
        .collect();
    let by_id: HashMap<&str, &Value> = dated.iter().map(|rule| (text(rule, "id"), *rule)).collect();
    let mut watched = HashSet::new();
    let mut missing = Vec::new();
    let mut by_source: HashMap<&str, HashSet<String>> = HashMap::new();
    for (address, selectors) in locators {
        let mut targets = HashSet::new();
        for target in selectors.iter().flat_map(|selector| &selector.targets) {
            let Some(rule) = by_id.get(target.rule_id.as_str()) else {
                continue;
            };
            let date = match &target.release_line {
                None => &rule["deadline"],
                Some(line) => &rule["releaseLineDeadlines"][line],
            };
            if truthy(date) {
                targets.insert(format!(
                    "{}:{}",
                    target.rule_id,
                    target.release_line.as_deref().unwrap_or_default()
                ));
            }
        }
        for rule in &dated {
            // Some vendors remove retired releases from their live calendar. A locator for
            // the rule's exact archive verifies those dates against the retained evidence.
            let applies = sources(rule).any(|source| {
                source["archiveUrl"] == address.as_str()
                    || (source["url"] == address.as_str()
                        && !locators
                            .contains_key(source["archiveUrl"].as_str().unwrap_or_default()))
            });
            if truthy(&rule["x-release-line-sources"]) || !applies {
                continue;
            }
            let mut lines: Vec<&str> = rule["releaseLineDeadlines"]
                .as_object()
                .map(|lines| lines.keys().map(String::as_str).collect())
                .unwrap_or_default();
            if lines.is_empty() {
                lines.push("");
            }
            let id = text(rule, "id");
            let absent: Vec<String> = lines
                .iter()
                .map(|line| format!("{id}:{line}"))
                .filter(|key| !targets.contains(key))
                .collect();
            if absent.is_empty() {
                watched.insert(id.to_owned());
            } else {
                missing.extend(absent.iter().map(|key| format!("{address} {key}")));
            }
        }
        by_source.insert(address, targets);
    }
    for rule in &dated {
        let Some(line_sources) = rule["x-release-line-sources"].as_object() else {
            continue;
        };
        let id = text(rule, "id");
        let uncovered: Vec<String> = line_sources
            .iter()
            .filter_map(|(line, source)| {
                let key = format!("{id}:{line}");
                let covered = source
                    .as_str()
                    .and_then(|address| by_source.get(address))
                    .is_some_and(|targets| targets.contains(&key));
                let shown = source
                    .as_str()
                    .map_or_else(|| source.to_string(), str::to_owned);
                (!covered).then(|| format!("{shown} {key}"))
            })
            .collect();
        if uncovered.is_empty() {
            watched.insert(id.to_owned());
        } else {
            missing.extend(uncovered);
        }
    }
    let mut watched_rules: Vec<String> = watched.into_iter().collect();
    watched_rules.sort_by(|a, b| js::cmp(a, b));
    missing.sort_by(|a, b| js::cmp(a, b));
    Coverage {
        dated_rules: dated.len(),
        watched_rules,
        missing_targets: missing,
    }
}
