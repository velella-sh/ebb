//! Ported from `src/dependency-tree.ts`.

pub mod cargo;
pub mod python;
pub mod semver_range;

use std::cmp::Ordering;
use std::collections::{HashMap, HashSet};
use std::sync::{Arc, LazyLock};

use indexmap::{IndexMap, IndexSet};
use regex::Regex;
use serde_json::{Map, Value, json};

use crate::dependency_graph::DependencyGraph;
use crate::errors::{EbbError, EbbErrorCode};
use crate::purl::{PackageUrl, format_purl, identity_of, js_cmp, js_trim, parse_purl};
use crate::registry::{js_entries, parse_day};
use crate::vers::pep440::{PEP440_SCHEME, compile_pep440, pep440_prerelease};
use crate::vers::semver::{compare_strict_semver, is_valid_strict_semver};

use cargo::{cargo_edges, cargo_request};

#[derive(Clone, Copy, Default)]
pub struct TreeAtDateOptions<'a> {
    /// Inclusive UTC day.
    pub as_of: &'a str,
    /// Registry range for the root.
    pub range: Option<&'a str>,
    /// Explicit PEP 508 marker values.
    pub python_environment: Option<&'a IndexMap<String, String>>,
    pub max_depth: Option<f64>,
    pub max_nodes: Option<f64>,
    pub max_requirements: Option<f64>,
}

fn pattern(text: &str) -> Regex {
    Regex::new(text).expect("a constant pattern")
}

static PYTHON_PACKAGE: LazyLock<Regex> = LazyLock::new(|| {
    pattern(r"(?i)^([a-z0-9](?:[a-z0-9._-]*[a-z0-9])?)[\s\x{feff}]*([^\n\r\x{2028}\x{2029}]*)$")
});

fn limit(value: Option<f64>, maximum: u32, label: &str, minimum: u32) -> Result<usize, EbbError> {
    let count = value.unwrap_or(f64::from(maximum));
    if count.fract() != 0.0 || count < f64::from(minimum) || count > f64::from(maximum) {
        return Err(EbbError::plain(
            EbbErrorCode::Internal,
            format!("{label} must be an integer from {minimum} to {maximum}."),
        ));
    }
    Ok(count as usize)
}

/// The canonical package URL of a registry dependency name.
pub fn dependency_purl(registry: &str, name: &str) -> Option<String> {
    static CARGO: LazyLock<Regex> = LazyLock::new(|| pattern(r"(?i)^[a-z0-9_-]+$"));
    static NPM: LazyLock<Regex> =
        LazyLock::new(|| pattern(r"(?i)^(?:(@[a-z0-9._~-]+)/)?([a-z0-9._~-]+)$"));
    let format = |namespace: Option<&str>, name: &str| {
        format_purl(&PackageUrl {
            kind: registry.to_owned(),
            namespace: namespace.map(str::to_owned),
            name: name.to_owned(),
            version: None,
            qualifiers: None,
            subpath: None,
        })
        .ok()
    };
    match registry {
        "pypi" if PYTHON_PACKAGE.captures(name).is_some_and(|c| &c[1] == name) => {
            format(None, name)
        }
        "cargo" if CARGO.is_match(name) => format(None, name),
        "npm" => {
            let found = NPM.captures(name)?;
            format(found.get(1).map(|part| part.as_str()), &found[2])
        }
        _ => None,
    }
}

#[derive(Default)]
struct Declaration {
    requirement: String,
    name: String,
    range: String,
    marker: Option<String>,
    reason: Option<&'static str>,
    features: Vec<String>,
}

fn python_requirement(requirement: &str) -> Declaration {
    let separator = requirement.find(';');
    let spec = js_trim(&requirement[..separator.unwrap_or(requirement.len())]);
    let mut declaration = Declaration {
        requirement: requirement.to_owned(),
        ..Declaration::default()
    };
    let Some(found) = PYTHON_PACKAGE.captures(spec) else {
        declaration.reason = Some("unsupported-requirement");
        return declaration;
    };
    let suffix = js_trim(&found[2]);
    declaration.name = found[1].to_owned();
    declaration.range = suffix
        .strip_prefix('(')
        .and_then(|rest| rest.strip_suffix(')'))
        .unwrap_or(suffix)
        .to_owned();
    declaration.reason = suffix.starts_with('[').then_some("python-extra");
    declaration.marker = separator.map(|at| requirement[at + 1..].to_owned());
    declaration
}

fn declarations(requirements: &Value) -> Vec<Declaration> {
    let mut found: Vec<Declaration> = match requirements {
        Value::Array(items) => items
            .iter()
            .map(|item| python_requirement(item.as_str().unwrap_or_default()))
            .collect(),
        Value::Object(map) => js_entries(map)
            .into_iter()
            .map(|(name, range)| {
                let range = range.as_str().unwrap_or_default();
                Declaration {
                    requirement: format!("{name} {range}"),
                    name: name.clone(),
                    range: range.to_owned(),
                    ..Declaration::default()
                }
            })
            .collect(),
        _ => Vec::new(),
    };
    found.sort_by(|a, b| {
        js_cmp(&a.name, &b.name).then_with(|| js_cmp(&a.requirement, &b.requirement))
    });
    found
}

fn sorted(items: impl IntoIterator<Item = String>) -> Vec<String> {
    let mut items: Vec<String> = items.into_iter().collect();
    items.sort_by(|a, b| js_cmp(a, b));
    items
}

/// One declaration per package, and the omitted requirements with their reasons.
fn cargo_declarations(
    data: &Value,
    requested: &[String],
) -> (Vec<Declaration>, Vec<(String, String)>) {
    let mut omissions = Vec::new();
    let mut found: HashMap<String, (HashSet<String>, HashSet<String>)> = HashMap::new();
    for edge in cargo_edges(data, requested) {
        if let Some(reason) = edge.reason {
            omissions.push((format!("{} {}", edge.name, edge.range), reason.to_owned()));
            continue;
        }
        let entry = found.entry(edge.name).or_default();
        entry.0.insert(edge.range);
        entry.1.extend(edge.features);
    }
    let declared = sorted(found.keys().cloned())
        .into_iter()
        .map(|name| {
            let (ranges, features) = found.remove(&name).unwrap_or_default();
            let range = sorted(ranges).join(", ");
            Declaration {
                requirement: format!("{name} {range}"),
                name,
                range,
                features: sorted(features),
                ..Declaration::default()
            }
        })
        .collect();
    (declared, omissions)
}

struct Candidate {
    version: String,
    prerelease: bool,
    release: Value,
}

struct Walk<'a> {
    graph: &'a dyn DependencyGraph,
    as_of: &'a str,
    registry: &'a str,
    environment: IndexMap<String, String>,
    max_depth: usize,
    max_nodes: usize,
    max_requirements: usize,
    issues: Vec<Value>,
    history: HashMap<String, Arc<Vec<Candidate>>>,
    path: Vec<(String, String)>,
    /// The shallowest depth and every requested Cargo feature that each release was expanded with.
    expanded: HashMap<String, (usize, IndexSet<String>)>,
    depth_limited: bool,
    attempted: usize,
    exhausted: bool,
}

impl Walk<'_> {
    fn report(&mut self, reason: &str, requirement: &str, dependency: Option<&str>) {
        let path: Vec<Value> = self
            .path
            .iter()
            .map(|(purl, version)| json!({ "purl": purl, "version": version }))
            .collect();
        let mut issue = json!({ "path": path, "requirement": requirement, "reason": reason });
        if let Some(purl) = dependency {
            issue["purl"] = purl.into();
        }
        self.issues.push(issue);
    }

    fn candidates(&mut self, dependency: &str) -> Result<Arc<Vec<Candidate>>, EbbError> {
        if let Some(cached) = self.history.get(dependency) {
            return Ok(cached.clone());
        }
        let releases = self.graph.releases(dependency)?;
        let mut selected = Vec::new();
        for release in releases.iter() {
            let published = &release["published"];
            if !published.is_null()
                && !published
                    .as_str()
                    .is_some_and(|day| parse_day(day).is_some() && day <= self.as_of)
            {
                continue;
            }
            let version = release["version"].as_str().unwrap_or_default();
            if version.encode_utf16().count() > 256 {
                continue;
            }
            let prerelease = if self.registry == "pypi" {
                // Unorderable version strings are outside the PEP 440 projection.
                let Ok(prerelease) = pep440_prerelease(version) else {
                    continue;
                };
                prerelease
            } else if is_valid_strict_semver(version) {
                version.split('+').next().unwrap_or_default().contains('-')
            } else {
                continue;
            };
            selected.push(Candidate {
                version: version.to_owned(),
                prerelease,
                release: release.clone(),
            });
        }
        let compare = if self.registry == "pypi" {
            PEP440_SCHEME.compare
        } else {
            compare_strict_semver
        };
        // Every version here was accepted by its scheme above.
        selected.sort_by(|a, b| {
            compare(&b.version, &a.version)
                .unwrap_or_default()
                .cmp(&0)
                .then_with(|| js_cmp(&b.version, &a.version))
        });
        let selected = Arc::new(selected);
        self.history.insert(dependency.to_owned(), selected.clone());
        Ok(selected)
    }

    fn consume(&mut self, requirement: &str, dependency: Option<&str>) -> bool {
        self.attempted += 1;
        if self.attempted <= self.max_requirements {
            return true;
        }
        self.report("requirement-limit", requirement, dependency);
        self.exhausted = true;
        false
    }

    /// A matcher for one declared range and whether it admits prereleases.
    #[allow(clippy::type_complexity)]
    fn constraint(&self, range: &str) -> Option<(Box<dyn Fn(&str) -> bool>, bool)> {
        if range.encode_utf16().count() > 1024 {
            return None;
        }
        if self.registry == "pypi" {
            let compiled = compile_pep440(range).ok()?;
            let prereleases = compiled.prereleases;
            return Some((
                Box::new(move |version| compiled.matches(version).unwrap_or(false)),
                prereleases,
            ));
        }
        Some((
            semver_range::semver_range(range, self.registry == "cargo")?,
            true,
        ))
    }

    fn visit(
        &mut self,
        dependency: &str,
        range: &str,
        requirement: &str,
        features: &[String],
    ) -> Result<Option<Value>, EbbError> {
        if self.path.len() > self.max_depth {
            self.depth_limited = true;
            self.report("depth-limit", requirement, Some(dependency));
            return Ok(None);
        }
        let Some((matches, prereleases)) = self.constraint(range) else {
            self.report("unsupported-requirement", requirement, Some(dependency));
            return Ok(None);
        };
        let available = self.candidates(dependency)?;
        if available.is_empty() {
            self.report("no-recorded-release-at-date", requirement, Some(dependency));
            return Ok(None);
        }
        let eligible: Vec<&Candidate> = available
            .iter()
            .filter(|candidate| matches(&candidate.version))
            .collect();
        if eligible.iter().any(|c| c.release["published"].is_null()) {
            self.report(
                "publication-date-unavailable",
                requirement,
                Some(dependency),
            );
        }
        let dated: Vec<&&Candidate> = eligible
            .iter()
            .filter(|c| !c.release["published"].is_null())
            .collect();
        let selected = if prereleases {
            dated.first()
        } else {
            dated.iter().find(|c| !c.prerelease).or(dated.first())
        };
        let Some(selected) = selected else {
            if eligible.is_empty() {
                self.report("no-matching-version", requirement, Some(dependency));
            }
            return Ok(None);
        };
        let release = &selected.release;
        let version = selected.version.as_str();
        if self
            .path
            .iter()
            .any(|(purl, found)| purl == dependency && found == version)
        {
            self.report("cycle", requirement, Some(dependency));
            return Ok(None);
        }

        let mut node = json!({
            "purl": dependency,
            "version": version,
            "published": release["published"],
            "dependencies": [],
        });
        let key = format!("{dependency}@{version}");
        let cargo = release.get("cargo").filter(|data| data.is_object());
        let requested = cargo.map_or_else(Vec::new, |data| cargo_request(data, features));
        // New features, or a shallower occurrence after a depth limit cut, can reach further branches.
        if let Some((depth, seen)) = self.expanded.get(&key)
            && requested.iter().all(|feature| seen.contains(feature))
            && (!self.depth_limited || self.path.len() >= *depth)
        {
            node["repeated"] = true.into();
            return Ok(Some(node));
        }
        if !self.expanded.contains_key(&key) && self.expanded.len() >= self.max_nodes {
            self.report("node-limit", requirement, Some(dependency));
            return Ok(None);
        }
        let mut unified = self
            .expanded
            .get(&key)
            .map_or_else(IndexSet::new, |(_, seen)| seen.clone());
        unified.extend(requested);
        let wanted: Vec<String> = unified.iter().cloned().collect();
        self.expanded.insert(key, (self.path.len(), unified));
        let cargo = cargo.map(|data| cargo_declarations(data, &wanted));
        self.path.push((dependency.to_owned(), version.to_owned()));
        let (declared, mut omissions) = match cargo {
            Some((declared, omissions)) => (Some(declared), omissions),
            None => {
                let omissions = release["omissions"]
                    .as_array()
                    .into_iter()
                    .flatten()
                    .map(|item| {
                        let text = |i: usize| item[i].as_str().unwrap_or_default().to_owned();
                        (text(0), text(1))
                    })
                    .collect();
                (None, omissions)
            }
        };
        omissions.sort_by(|(a, ar), (b, br)| match js_cmp(a, b) {
            Ordering::Equal => js_cmp(ar, br),
            order => order,
        });
        for (omitted, reason) in &omissions {
            if !self.consume(omitted, Some(dependency)) {
                break;
            }
            self.report(reason, omitted, Some(dependency));
        }
        if declared.is_none() && release["requirements"].is_null() {
            self.report("requirements-unavailable", requirement, Some(dependency));
        } else if !self.exhausted {
            let declared = declared.unwrap_or_else(|| declarations(&release["requirements"]));
            let mut children = Vec::new();
            for declaration in declared {
                let text = declaration.requirement.as_str();
                if !self.consume(text, None) {
                    break;
                }
                if let Some(marker) = &declaration.marker {
                    match python::python_marker(marker, &self.environment) {
                        Some(false) => continue,
                        None => {
                            let purl = dependency_purl(self.registry, &declaration.name);
                            self.report("python-marker-unavailable", text, purl.as_deref());
                            continue;
                        }
                        Some(true) => {}
                    }
                }
                let child = dependency_purl(self.registry, &declaration.name);
                match (&child, declaration.reason) {
                    (Some(child), None) => {
                        let found =
                            self.visit(child, &declaration.range, text, &declaration.features)?;
                        children.extend(found);
                    }
                    (_, reason) => self.report(
                        reason.unwrap_or("unsupported-requirement"),
                        text,
                        child.as_deref(),
                    ),
                }
                if self.exhausted {
                    break;
                }
            }
            node["dependencies"] = children.into();
        }
        self.path.pop();
        Ok(Some(node))
    }
}

/// An offline runtime dependency tree as of a UTC day, from recorded releases.
pub fn resolve_tree_at_date(
    graph: &dyn DependencyGraph,
    purl: &str,
    options: &TreeAtDateOptions,
) -> Result<Value, EbbError> {
    let as_of = options.as_of;
    if parse_day(as_of).is_none() {
        return Err(EbbError::new(
            EbbErrorCode::InvalidDate,
            "asOf must be a UTC day written as YYYY-MM-DD.",
        ));
    }
    let max_depth = limit(options.max_depth, 32, "maxDepth", 0)?;
    let max_nodes = limit(options.max_nodes, 1000, "maxNodes", 1)?;
    let max_requirements = limit(options.max_requirements, 5000, "maxRequirements", 0)?;
    let parsed = versionless(purl)?;
    let canonical = identity_of(&parsed)?;
    let registry = parsed.kind.as_str();
    let omitted = |requirement: &str, reason: &str| {
        let mut issue = Map::new();
        issue.insert("path".into(), json!([]));
        issue.insert("purl".into(), canonical.clone().into());
        issue.insert("requirement".into(), requirement.into());
        issue.insert("reason".into(), reason.into());
        json!({ "root": null, "issues": [issue] })
    };
    if !matches!(registry, "npm" | "pypi" | "cargo") {
        return Ok(omitted(options.range.unwrap_or(""), "unsupported-registry"));
    }
    let root_range = options
        .range
        .unwrap_or(if registry == "pypi" { "" } else { "*" });
    if !graph.has_releases() {
        return Ok(omitted(root_range, "history-unavailable"));
    }
    let mut walk = Walk {
        graph,
        as_of,
        registry,
        environment: options.python_environment.cloned().unwrap_or_default(),
        max_depth,
        max_nodes,
        max_requirements,
        issues: Vec::new(),
        history: HashMap::new(),
        path: Vec::new(),
        expanded: HashMap::new(),
        depth_limited: false,
        attempted: 0,
        exhausted: false,
    };
    let root = walk.visit(&canonical, root_range, root_range, &["default".to_owned()])?;
    Ok(json!({ "root": root, "issues": walk.issues }))
}

/// A parsed package URL without version, subpath or qualifiers.
pub(crate) fn versionless(purl: &str) -> Result<PackageUrl, EbbError> {
    let parsed = parse_purl(purl)?;
    let set = |value: &Option<String>| value.as_deref().is_some_and(|v| !v.is_empty());
    if set(&parsed.version) || set(&parsed.subpath) || parsed.qualifiers.is_some() {
        return Err(EbbError::plain(
            EbbErrorCode::InvalidPurl,
            "Expected a versionless package URL.",
        ));
    }
    Ok(parsed)
}
