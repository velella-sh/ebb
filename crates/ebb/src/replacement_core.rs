//! Ported from `src/replacement-core.ts`.

use std::sync::LazyLock;

use regex::Regex;
use serde_json::{Map, Value, json};

use crate::check_core::{CheckOptions, check, resolve_candidate_rules};
use crate::errors::EbbError;
use crate::purl::{format_purl, js_space, js_trim, normalize_purl, parse_purl};
use crate::relocation::{RelocationStep, Step, follow_relocations};

/// The package URL a bare replacement name stands for in the component's ecosystem.
fn package_purl(kind: &str, value: &str) -> Option<String> {
    static PATTERNS: LazyLock<[Regex; 9]> = LazyLock::new(|| {
        [
            r"^(?:@[a-z0-9-~][a-z0-9._~-]*/)?[a-z0-9-~][a-z0-9._~-]*(?:@[A-Za-z0-9._+-]+)?$",
            r"^[A-Za-z0-9][A-Za-z0-9._-]*$",
            r"^([A-Za-z0-9._-]+):([A-Za-z0-9._-]+)(?::([A-Za-z0-9._+-]+))?$",
            r"^[a-z0-9.-]+\.[a-z]{2,}(?:/[A-Za-z0-9._~-]+)+$",
            r"^[a-z0-9]+(?:[._-][a-z0-9]+)*/[a-z0-9]+(?:[._-][a-z0-9]+)*$",
            r"^[a-z][a-z0-9_-]*$",
            r"^[a-z][a-z0-9_]*$",
            r"^[a-z0-9][a-z0-9._-]*$",
            r"\.[A-Z]",
        ]
        .map(|pattern| Regex::new(pattern).expect("a constant pattern"))
    });
    let [
        npm,
        plain,
        maven,
        golang,
        composer,
        cargo,
        underscore,
        gem,
        dotted,
    ] = &*PATTERNS;
    if value.chars().any(js_space) || value.contains("://") || value.contains(['(', ')']) {
        return None;
    }
    let fits = |pattern: &Regex| {
        pattern
            .is_match(value)
            .then(|| format!("pkg:{kind}/{value}"))
    };
    match kind {
        "npm" => fits(npm),
        "pypi" => fits(plain)
            .filter(|_| value.bytes().any(|b| b.is_ascii_lowercase()) && !dotted.is_match(value)),
        "maven" => maven.captures(value).map(|found| {
            let version = found
                .get(3)
                .map_or_else(String::new, |v| format!("@{}", v.as_str()));
            format!("pkg:maven/{}/{}{version}", &found[1], &found[2])
        }),
        "nuget" => fits(plain),
        "golang" => fits(golang),
        "composer" => fits(composer),
        "cargo" => fits(cargo),
        "hex" | "pub" => fits(underscore),
        "gem" => fits(gem),
        _ => None,
    }
}

fn normalized(purl: &str) -> Result<String, EbbError> {
    let normalized = normalize_purl(purl)?;
    parse_purl(&normalized)?;
    Ok(normalized)
}

fn component_type(purl_or_name: &str, rule_id: &str) -> Result<Option<String>, EbbError> {
    if js_trim(purl_or_name).to_lowercase().starts_with("pkg:") {
        return Ok(Some(parse_purl(&normalize_purl(purl_or_name)?)?.kind));
    }
    let rules = resolve_candidate_rules(purl_or_name)?;
    rules
        .iter()
        .find(|rule| rule.id == rule_id)
        .map(|rule| Ok(parse_purl(&rule.purl)?.kind))
        .transpose()
}

pub fn format_replacement(
    purl_or_name: &str,
    rule_id: &str,
    raw_replacement: &str,
) -> Result<Option<String>, EbbError> {
    let trimmed = js_trim(raw_replacement);
    if trimmed.is_empty() {
        return Ok(None);
    }
    if trimmed.to_lowercase().starts_with("pkg:") {
        return normalized(trimmed).map(Some);
    }
    let kind = component_type(purl_or_name, rule_id)?;
    match kind.and_then(|kind| package_purl(&kind, trimmed)) {
        Some(candidate) => normalized(&candidate).map(Some),
        None => Ok(Some(trimmed.to_owned())),
    }
}

fn matches_of(purl: &str, version: &str) -> Result<Vec<Value>, EbbError> {
    let mut result = check(purl, Some(version), &CheckOptions::default())?;
    Ok(match result["matches"].take() {
        Value::Array(matches) => matches,
        _ => Vec::new(),
    })
}

fn has_items(found: &Value) -> bool {
    found["replacements"]
        .as_array()
        .is_some_and(|items| !items.is_empty())
}

fn candidates_of(matches: &[Value]) -> Vec<Value> {
    matches
        .iter()
        .find(|found| has_items(found))
        .and_then(|found| found["replacements"].as_array().cloned())
        .unwrap_or_default()
}

fn replacement_of(purl: &str, matches: &[Value]) -> Result<Option<String>, EbbError> {
    let found = matches.iter().find(|found| {
        found["replacement"]
            .as_str()
            .is_some_and(|text| !js_trim(text).is_empty())
    });
    match found {
        Some(found) => format_replacement(
            purl,
            found["ruleId"].as_str().unwrap_or_default(),
            found["replacement"].as_str().unwrap_or_default(),
        ),
        None => Ok(None),
    }
}

/// The replacement named by the highest-precedence matching rule.
pub fn replacement_for(purl: &str, version: &str) -> Result<Option<String>, EbbError> {
    replacement_of(purl, &matches_of(purl, version)?)
}

/// Guidance, structured candidates, and the vendor's documented absence.
pub fn replacement_details(purl: &str, version: &str) -> Result<Value, EbbError> {
    let matches = matches_of(purl, version)?;
    let replacements = candidates_of(&matches);
    let mut details = Map::new();
    details.insert(
        "replacement".to_owned(),
        replacement_of(purl, &matches)?.into(),
    );
    let none = replacements.is_empty() && !matches.is_empty();
    details.insert("replacements".to_owned(), replacements.into());
    if none {
        let rules = resolve_candidate_rules(purl)?;
        let absent = matches.iter().find_map(|found| {
            let rule = rules
                .iter()
                .find(|rule| found["ruleId"] == rule.id.as_str())?;
            Some(&rule.raw["noSuccessor"]).filter(|value| !value.is_null())
        });
        if let Some(absent) = absent {
            details.insert("noSuccessor".to_owned(), absent.clone());
        }
    }
    Ok(details.into())
}

/// The version a relocation POM pins, when its range is one exact version.
fn pinned(vers: &str) -> Option<&str> {
    vers.strip_prefix("vers:maven/")
        .filter(|version| !version.is_empty() && !version.contains(['|', '<', '>', '=', '!', '*']))
}

/// The relocation rule that wins for a version, read as one hop.
fn relocation_step(purl: &str, version: &str) -> Result<Step, EbbError> {
    let matches = matches_of(purl, version)?;
    let Some(found) = matches.iter().find(|found| has_items(found)) else {
        return Ok(Step::Resolved);
    };
    let id = found["ruleId"].as_str().unwrap_or_default();
    if !id.starts_with("java.maven.") || !id.ends_with(".relocated") {
        return Ok(Step::Resolved);
    }
    let item = found["replacements"][0].clone();
    let pom = found["sources"]
        .as_array()
        .into_iter()
        .flatten()
        .filter_map(|source| source["url"].as_str())
        .find(|url| url.ends_with(".pom"));
    let Some(pom) = pom else {
        return Ok(Step::MissingPom);
    };
    // A target range is only recorded when the POM pins another version; otherwise the version is kept.
    let next = pinned(item["vers"].as_str().unwrap_or_default())
        .unwrap_or(version)
        .to_owned();
    Ok(Step::Moved(RelocationStep {
        pom: pom.to_owned(),
        version: next,
        item,
    }))
}

/// The structured replacements of the winning rule. A Maven relocation is followed to its last target.
pub fn replacements_for(purl: &str, version: &str) -> Result<Vec<Value>, EbbError> {
    let items = candidates_of(&matches_of(purl, version)?);
    if items.is_empty() || !purl.starts_with("pkg:maven/") {
        return Ok(items);
    }
    let mut query = parse_purl(&normalize_purl(purl)?)?;
    let qualifiers = query.qualifiers.take();
    query.version = None;
    let (item, path) = follow_relocations(&format_purl(&query)?, version, relocation_step)?;
    let Some(mut item) = item else {
        return Ok(items);
    };
    // A relocation moves the whole POM, so the classifier and type of the query still apply.
    if qualifiers.is_some() {
        let mut target = parse_purl(item["purl"].as_str().unwrap_or_default())?;
        target.qualifiers = qualifiers;
        item["purl"] = format_purl(&target)?.into();
    }
    item["relocation"] = json!(path);
    Ok(vec![item])
}
