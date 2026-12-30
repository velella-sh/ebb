//! Ported from `tools/rules/rule-cases.ts`: behaviour cases written as data.

use crate::js::{self, re};
use crate::{Error, Result};
use indexmap::{IndexMap, IndexSet};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::path::Path;
use velella_ebb::purl::purl_identity;
use velella_ebb::purl_alias::registered_rule_alias;
use velella_ebb::registry::{registry_v2_issues, validate_registry_v2};
use velella_ebb::validate::js::locale_compare;
use velella_ebb::vers::vers_contains_str;

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct RuleCase {
    pub purl: String,
    pub version: String,
    /// Every rule id that must match; no other rule may match.
    pub rules: Vec<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub scope: Option<String>,
    /// `module.symbol` a source file uses. Judged by symbol rules only.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub symbol: Option<String>,
}

#[derive(Debug, Serialize)]
pub struct RuleCaseFailure {
    pub file: String,
    pub case: RuleCase,
    pub actual: Vec<String>,
}

#[derive(Debug, Serialize)]
pub struct RuleCaseResult {
    pub checked: usize,
    pub failures: Vec<RuleCaseFailure>,
}

fn names(directory: &Path) -> std::io::Result<Vec<String>> {
    let mut names = Vec::new();
    for entry in std::fs::read_dir(directory)? {
        let name = entry?.file_name().to_string_lossy().into_owned();
        if name.ends_with(".json") {
            names.push(name);
        }
    }
    names.sort_by(|a, b| js::cmp(a, b));
    Ok(names)
}

fn read_json(path: &Path) -> Result<Value> {
    Ok(serde_json::from_str(&std::fs::read_to_string(path)?)?)
}

/// Every valid rule registry under `<root>/registry`; lint reports the invalid ones.
pub fn registry_rules(root: &Path) -> Result<Vec<Value>> {
    let directory = root.join("registry");
    let mut rules = Vec::new();
    for name in names(&directory)? {
        let value = read_json(&directory.join(name))?;
        if value["schemaVersion"] == "ebb.registry.v2" && registry_v2_issues(&value).is_empty() {
            validate_registry_v2(&value).map_err(|e| Error(e.message))?;
            rules.extend(value["rules"].as_array().cloned().unwrap_or_default());
        }
    }
    Ok(rules)
}

fn text<'a>(rule: &'a Value, key: &str) -> &'a str {
    rule[key].as_str().unwrap_or_default()
}

fn matchers(rule: &Value) -> &[Value] {
    rule["usage"].as_array().map_or(&[], Vec::as_slice)
}

fn is_source_usage_rule(rule: &Value) -> bool {
    let scope = rule["usageScope"]
        .as_str()
        .or_else(|| rule["x-usage"]["scope"].as_str());
    scope == Some("source")
}

fn is_symbol_rule(rule: &Value) -> bool {
    matchers(rule).iter().any(|m| m["kind"] == "symbol")
}

/// A browser symbol PURL identifies an API usage directly.
fn is_browser_symbol_rule(rule: &Value) -> bool {
    let pattern = re!(r"^pkg:generic/browser-extension/(?:chrome|edge|firefox)/symbol/([^/]+)$");
    let Some(found) = js::first(pattern, text(rule, "purl")) else {
        return false;
    };
    let symbol = js::group(&found, 1);
    let matchers = matchers(rule);
    !matchers.is_empty()
        && matchers.iter().all(|m| {
            m["kind"] == "symbol"
                && m["module"].as_str().is_none_or(str::is_empty)
                && m["symbol"] == symbol
        })
}

fn identity(purl: &str) -> Result<String> {
    purl_identity(purl).map_err(|e| Error(e.message))
}

/// The sorted rule IDs that apply to a component or its source at a version.
pub fn matching_rules(
    rules: &[&Value],
    purl: &str,
    version: &str,
    scope: Option<&str>,
    symbol: Option<&str>,
) -> Result<Vec<String>> {
    let requested = identity(purl)?;
    let identities = rules
        .iter()
        .map(|rule| identity(text(rule, "purl")))
        .collect::<Result<Vec<_>>>()?;
    let wanted = if identities.contains(&requested) {
        requested.clone()
    } else {
        registered_rule_alias(&requested).map_or(requested.clone(), str::to_owned)
    };
    let mut ids = Vec::new();
    for (rule, own) in rules.iter().zip(&identities) {
        let applies = match symbol {
            Some(symbol) => matchers(rule).iter().any(|matcher| {
                let joined: Vec<&str> = [&matcher["module"], &matcher["symbol"]]
                    .iter()
                    .filter_map(|part| part.as_str())
                    .filter(|part| !part.is_empty())
                    .collect();
                matcher["kind"] == "symbol" && joined.join(".") == symbol
            }),
            None if scope == Some("source") => is_source_usage_rule(rule),
            None => {
                !is_source_usage_rule(rule)
                    && (!is_symbol_rule(rule) || is_browser_symbol_rule(rule))
            }
        };
        if applies
            && *own == wanted
            && vers_contains_str(text(rule, "vers"), version).map_err(|e| Error(e.message))?
        {
            ids.push(text(rule, "id").to_owned());
        }
    }
    ids.sort_by(|a, b| locale_compare(a, b));
    Ok(ids)
}

/// One snapshot of the rules, indexed for repeated case evaluation.
pub struct CaseMatcher<'a> {
    identities: IndexMap<String, Vec<&'a Value>>,
}

/// Indexes the rules by identity.
pub fn case_matcher(rules: &[Value]) -> Result<CaseMatcher<'_>> {
    let mut identities: IndexMap<String, Vec<&Value>> = IndexMap::new();
    for rule in rules {
        identities
            .entry(identity(text(rule, "purl"))?)
            .or_default()
            .push(rule);
    }
    Ok(CaseMatcher { identities })
}

impl CaseMatcher<'_> {
    /// The rules that match one case.
    pub fn matching(&self, item: &RuleCase) -> Result<Vec<String>> {
        let identity = identity(&item.purl)?;
        let candidates = self
            .identities
            .get(&identity)
            .or_else(|| self.identities.get(registered_rule_alias(&identity)?))
            .map_or(&[][..], Vec::as_slice);
        matching_rules(
            candidates,
            &identity,
            &item.version,
            item.scope.as_deref(),
            item.symbol.as_deref(),
        )
    }
}

fn is_rule_case(value: &Value) -> bool {
    value["purl"].is_string()
        && value["version"].is_string()
        && value.get("scope").is_none_or(|s| s == "source")
        && value["rules"]
            .as_array()
            .is_some_and(|ids| ids.iter().all(Value::is_string))
}

fn to_case(value: &Value) -> RuleCase {
    let text = |key: &str| value[key].as_str().map(str::to_owned);
    RuleCase {
        purl: text("purl").unwrap_or_default(),
        version: text("version").unwrap_or_default(),
        rules: value["rules"]
            .as_array()
            .into_iter()
            .flatten()
            .filter_map(|id| id.as_str().map(str::to_owned))
            .collect(),
        scope: text("scope"),
        symbol: text("symbol"),
    }
}

/// Reads `cases/*.json`. `symbols` adds the symbol cases, which `check` cannot judge.
pub fn read_cases(root: &Path, symbols: bool) -> Result<IndexMap<String, Vec<RuleCase>>> {
    let mut files = IndexMap::new();
    let listed = match names(&root.join("cases")) {
        Ok(listed) => listed,
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => return Ok(files),
        Err(error) => return Err(error.into()),
    };
    for name in listed {
        let path = format!("cases/{name}");
        let value = read_json(&root.join(&path))?;
        let Some(cases) = value["cases"]
            .as_array()
            .filter(|cases| cases.iter().all(is_rule_case))
        else {
            return Err(Error(format!(
                "{path} must hold {{ \"cases\": [{{ \"purl\", \"version\", \"rules\": [...] }}] }}"
            )));
        };
        let extra = value.get("symbols").filter(|s| !s.is_null());
        let extra = match extra {
            None => &[][..],
            Some(extra) => extra
                .as_array()
                .filter(|list| {
                    list.iter()
                        .all(|item| is_rule_case(item) && item["symbol"].is_string())
                })
                .ok_or_else(|| {
                    Error(format!(
                        "{path} \"symbols\" must hold [{{ \"purl\", \"version\", \"symbol\", \"rules\": [...] }}]"
                    ))
                })?,
        };
        let mut read: Vec<RuleCase> = cases.iter().map(to_case).collect();
        if symbols {
            read.extend(extra.iter().map(to_case));
        }
        files.insert(path, read);
    }
    Ok(files)
}

/// Checks the cases against the registry; with `rule_ids`, only those a change to them can break.
pub fn check_cases(root: &Path, rule_ids: Option<&IndexSet<String>>) -> Result<RuleCaseResult> {
    let rules = registry_rules(root)?;
    let mut touched = IndexSet::new();
    if let Some(ids) = rule_ids {
        for rule in rules.iter().filter(|r| ids.contains(text(r, "id"))) {
            touched.insert(identity(text(rule, "purl"))?);
        }
    }
    let matcher = case_matcher(&rules)?;
    let mut result = RuleCaseResult {
        checked: 0,
        failures: Vec::new(),
    };
    for (file, cases) in read_cases(root, true)? {
        for item in cases {
            if let Some(ids) = rule_ids
                && !item.rules.iter().any(|id| ids.contains(id))
                && !touched.contains(&identity(&item.purl)?)
            {
                continue;
            }
            result.checked += 1;
            let actual = matcher.matching(&item)?;
            let mut expected = item.rules.clone();
            expected.sort_by(|a, b| locale_compare(a, b));
            if actual.join("\n") != expected.join("\n") {
                result.failures.push(RuleCaseFailure {
                    file: file.clone(),
                    case: item,
                    actual,
                });
            }
        }
    }
    Ok(result)
}

/// One line that names the case and what it got.
pub fn render_case_failure(failure: &RuleCaseFailure) -> String {
    let join = |ids: &[String]| {
        if ids.is_empty() {
            "no rule".to_owned()
        } else {
            ids.join(", ")
        }
    };
    format!(
        "{}: {}@{} expected {}, got {}",
        failure.file,
        failure.case.purl,
        failure.case.version,
        join(&failure.case.rules),
        join(&failure.actual)
    )
}
