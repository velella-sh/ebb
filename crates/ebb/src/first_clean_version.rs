//! Ported from `src/first-clean-version.ts`.

use std::cell::RefCell;
use std::collections::HashMap;
use std::sync::{Arc, LazyLock};

use regex::Regex;
use serde_json::{Value, json};

use crate::dependency_graph::DependencyGraph;
use crate::dependency_tree::{
    TreeAtDateOptions, dependency_purl, resolve_tree_at_date, versionless,
};
use crate::errors::{EbbError, EbbErrorCode};
use crate::purl::{identity_of, js_cmp, js_space};
use crate::registry::parse_day;
use crate::vers::js_sort;
use crate::vers::pep440::{PEP440_SCHEME, pep440_prerelease};
use crate::vers::semver::{compare_strict_semver, is_valid_strict_semver};

pub struct FirstCleanVersionOptions<'a> {
    /// Versionless package URL of the dependency to look for, in the same registry.
    pub dependency: &'a str,
    /// `range` is replaced by each walked release.
    pub tree: TreeAtDateOptions<'a>,
}

/// Declarations outside the runtime tree by definition.
const OUTSIDE_RUNTIME: [&str; 4] = ["npm-optional", "npm-peer", "cargo-optional", "cargo-target"];

fn hides(issue: &Value, registry: &str, dependency: &str) -> bool {
    static EXTRA: LazyLock<Regex> = LazyLock::new(|| {
        Regex::new(r";[^\n\r\x{2028}\x{2029}]*(?-u:\b)extra[\s\x{feff}]*==").expect("a constant")
    });
    static OR: LazyLock<Regex> =
        LazyLock::new(|| Regex::new(r"[\s\x{feff}]or[\s\x{feff}]").expect("a constant pattern"));
    let reason = issue["reason"].as_str().unwrap_or_default();
    let requirement = issue["requirement"].as_str().unwrap_or_default();
    if reason == "cycle" {
        return false;
    }
    let name = requirement
        .split(|c: char| js_space(c) || "[<>=!~(;".contains(c))
        .next()
        .unwrap_or_default();
    if dependency_purl(registry, name).as_deref() == Some(dependency) {
        return true;
    }
    let extra_only = reason == "python-marker-unavailable"
        && EXTRA.is_match(requirement)
        && !OR.is_match(requirement);
    !extra_only && !OUTSIDE_RUNTIME.contains(&reason)
}

fn brings(node: &Value, dependency: &str) -> bool {
    node["dependencies"]
        .as_array()
        .into_iter()
        .flatten()
        .any(|child| child["purl"] == dependency || brings(child, dependency))
}

/// Reads each history once for the whole walk.
struct Cached<'a> {
    graph: &'a dyn DependencyGraph,
    history: RefCell<HashMap<String, Arc<Vec<Value>>>>,
}

impl DependencyGraph for Cached<'_> {
    fn lookup(&self, purl: &str, line: &str) -> Result<Option<Value>, EbbError> {
        self.graph.lookup(purl, line)
    }

    fn has_releases(&self) -> bool {
        true
    }

    fn releases(&self, purl: &str) -> Result<Arc<Vec<Value>>, EbbError> {
        if let Some(found) = self.history.borrow().get(purl) {
            return Ok(found.clone());
        }
        let found = self.graph.releases(purl)?;
        self.history
            .borrow_mut()
            .insert(purl.to_owned(), found.clone());
        Ok(found)
    }
}

/// The first final release whose tree no longer brings in a dependency.
pub fn find_first_clean_version(
    graph: &dyn DependencyGraph,
    purl: &str,
    options: &FirstCleanVersionOptions,
) -> Result<Value, EbbError> {
    let as_of = options.tree.as_of;
    if parse_day(as_of).is_none() {
        return Err(EbbError::new(
            EbbErrorCode::InvalidDate,
            "asOf must be a UTC day written as YYYY-MM-DD.",
        ));
    }
    let root = versionless(purl)?;
    let root_purl = identity_of(&root)?;
    let target = versionless(options.dependency)?;
    let target_purl = identity_of(&target)?;
    if root.kind != target.kind {
        return Err(EbbError::plain(
            EbbErrorCode::InvalidPurl,
            "The package and the dependency must share a registry.",
        ));
    }
    let registry = root.kind.as_str();
    let mut result = json!({
        "purl": root_purl,
        "dependency": target_purl,
        "asOf": as_of,
        "status": "unknown",
        "firstClean": null,
        "reintroduced": [],
        "releases": [],
    });
    let exact = match registry {
        "npm" => "",
        "pypi" => "==",
        "cargo" => "=",
        _ => {
            result["reason"] = "unsupported-registry".into();
            return Ok(result);
        }
    };
    if !graph.has_releases() {
        result["reason"] = "history-unavailable".into();
        return Ok(result);
    }
    let cached = Cached {
        graph,
        history: RefCell::default(),
    };
    let is_final = |version: &str| {
        if version.encode_utf16().count() > 256 {
            false
        } else if registry == "pypi" {
            pep440_prerelease(version) == Ok(false)
        } else {
            is_valid_strict_semver(version)
                && !version.split('+').next().unwrap_or_default().contains('-')
        }
    };
    let compare = if registry == "pypi" {
        PEP440_SCHEME.compare
    } else {
        compare_strict_semver
    };
    let history = cached.releases(&root_purl)?;
    let mut walked: Vec<(&str, &Value)> = history
        .iter()
        .filter_map(|release| {
            let version = release["version"].as_str()?;
            let published = &release["published"];
            let observed = published.is_null()
                || published
                    .as_str()
                    .is_some_and(|day| parse_day(day).is_some() && day <= as_of);
            (is_final(version) && observed).then_some((version, published))
        })
        .collect();
    js_sort(&mut walked, |a, b| {
        Ok(match compare(a.0, b.0)? {
            0 => js_cmp(a.0, b.0) as i32,
            order => order,
        })
    })?;
    if walked.is_empty() {
        result["reason"] = "no-recorded-release-at-date".into();
        return Ok(result);
    }

    let mut releases = Vec::new();
    let mut reintroduced = Vec::new();
    let mut first_clean: Option<&str> = None;
    let (mut seen, mut gap, mut unverified) = (false, false, false);
    let mut previous = "unknown";
    for (version, published) in walked {
        let mut release =
            json!({ "version": version, "published": published, "dependency": "unknown" });
        let range = format!("{exact}{version}");
        let tree = resolve_tree_at_date(
            &cached,
            &root_purl,
            &TreeAtDateOptions {
                range: Some(&range),
                ..options.tree
            },
        )?;
        let selected = tree["root"]["version"] == version;
        let dependency = if selected && brings(&tree["root"], &target_purl) {
            "present"
        } else {
            let mut reasons: Vec<&str> = tree["issues"]
                .as_array()
                .into_iter()
                .flatten()
                .filter(|issue| hides(issue, registry, &target_purl))
                .filter_map(|issue| issue["reason"].as_str())
                .collect();
            if selected && reasons.is_empty() {
                "absent"
            } else {
                if reasons.is_empty() {
                    reasons.push("publication-date-unavailable");
                }
                reasons.sort_by(|a, b| js_cmp(a, b));
                reasons.dedup();
                release["reasons"] = json!(reasons);
                "unknown"
            }
        };
        release["dependency"] = dependency.into();
        releases.push(release);
        if dependency == "unknown" {
            gap = true;
            continue;
        }
        if dependency == "present" {
            seen = true;
            if first_clean.is_some() && previous == "absent" {
                reintroduced.push(version);
            }
        } else if seen && first_clean.is_none() {
            first_clean = Some(version);
            unverified = gap;
        }
        previous = dependency;
    }

    if first_clean.is_some() {
        result["status"] = if unverified { "unverified" } else { "dropped" }.into();
    } else if !gap {
        result["status"] = if seen {
            "never-dropped"
        } else {
            "never-present"
        }
        .into();
    }
    result["firstClean"] = json!(first_clean);
    result["reintroduced"] = json!(reintroduced);
    result["releases"] = releases.into();
    Ok(result)
}
