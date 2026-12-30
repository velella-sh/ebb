//! Ported from `tools/sources/source-independence.ts`.
//!
//! An independent source is a distinct official document that states the rule's claim.

use crate::js::{self, re};
use crate::{Error, Result, output};
use serde_json::{Value, json};
use std::path::Path;
use velella_ebb::confidence::is_official_source;
use velella_ebb::registry::is_iso_date;
use velella_ebb::rule_lint::default_rule_files;
use velella_ebb::validate::js::{Url, url};

const AGGREGATORS: [&str; 4] = [
    "endoflife.date",
    "wikipedia.org",
    "repology.org",
    "wikidata.org",
];
/// Specs that only define a status flag cannot corroborate a project's status.
const FLAG_DOCUMENTATION: [&str; 8] = [
    "https://go.dev/ref/mod",
    "https://learn.microsoft.com/nuget/nuget-org/deprecate-packages",
    "https://learn.microsoft.com/en-us/nuget/nuget-org/deprecate-packages",
    "https://packaging.python.org/specifications/project-status-markers",
    "https://packaging.python.org/en/latest/specifications/project-status-markers",
    "https://packaging.python.org/specifications/file-yanking",
    "https://packaging.python.org/en/latest/specifications/file-yanking",
    "https://doc.rust-lang.org/cargo/commands/cargo-yank.html",
];
const REASONS: [&str; 2] = ["sole-publisher", "second-source-unavailable"];

fn citation_url(value: Option<&Value>) -> Option<Url> {
    url(value?.as_str()?).filter(|url| {
        url.protocol == "https:" && url.username.is_empty() && url.password.is_empty()
    })
}

fn hostname(url: &Url) -> &str {
    match url.host.rsplit_once(':') {
        Some((name, port)) if port.bytes().all(|b| b.is_ascii_digit()) => name,
        _ => &url.host,
    }
}

fn is_aggregator(url: &Url) -> bool {
    let host = hostname(url);
    AGGREGATORS
        .iter()
        .any(|domain| host == *domain || host.ends_with(&format!(".{domain}")))
}

/// `decodeURIComponent`, `None` where it throws.
fn decode(text: &str) -> Option<String> {
    let mut bytes = Vec::new();
    let mut rest = text.as_bytes();
    while let Some((&first, tail)) = rest.split_first() {
        if first == b'%' {
            let hex = std::str::from_utf8(tail.get(..2)?).ok()?;
            if !hex.bytes().all(|b| b.is_ascii_hexdigit()) {
                return None;
            }
            bytes.push(u8::from_str_radix(hex, 16).ok()?);
            rest = &tail[2..];
        } else {
            bytes.push(first);
            rest = tail;
        }
    }
    String::from_utf8(bytes).ok()
}

fn capture(pattern: &fancy_regex::Regex, text: &str, index: usize) -> Option<String> {
    Some(js::first(pattern, text)?.get(index)?.as_str().to_owned())
}

fn document_key(url: &Url) -> String {
    let path = url.path.trim_end_matches('/');
    let host = hostname(url);
    let origin = format!("{}//{}", url.protocol, url.host);
    if host == "www.npmjs.com" || host == "registry.npmjs.org" {
        let package = if host == "www.npmjs.com" {
            capture(re!(r"^/package/(.+)$"), path, 1)
        } else {
            Some(path.get(1..).unwrap_or_default().to_owned())
        };
        if let Some(package) = package.filter(|p| !p.is_empty()) {
            // A malformed escape stays visible as its own document.
            let Some(decoded) = decode(&package) else {
                return format!("{origin}{path}");
            };
            if let Some(name) = capture(re!(r"^(@[^/]+/[^/]+|[^/@][^/]*)"), &decoded, 1) {
                return format!("npm:{name}");
            }
        }
    }
    if host == "packagist.org" || host == "repo.packagist.org" {
        let pattern = if host == "packagist.org" {
            re!(r"^/packages/([^/]+/[^/]+)$")
        } else {
            re!(r"^/p2?/([^/]+/[^/]+?)(?:~dev)?\.json$")
        };
        if let Some(name) = capture(pattern, path, 1) {
            return format!("packagist:{}", name.to_lowercase());
        }
    }
    if host == "pypi.org"
        && let Some(project) = capture(re!(r"^/(?:project|simple)/([^/]+)"), path, 1)
    {
        let name = js::replace_all(re!(r"[-_.]+"), &project.to_lowercase(), |_| "-".into());
        return format!("pypi:{name}");
    }
    if host == "github.com"
        && let Some(blob) = js::first(re!(r"^(/[^/]+/[^/]+)/blob(/.+)$"), path)
    {
        return format!(
            "https://raw.githubusercontent.com{}{}",
            js::group(&blob, 1),
            js::group(&blob, 2)
        );
    }
    format!("{origin}{path}")
}

fn official_document_key(url: &Url) -> Option<String> {
    if !is_official_source(&format!("https://{}{}", url.host, url.path)) {
        return None;
    }
    Some(document_key(url)).filter(|key| !FLAG_DOCUMENTATION.contains(&key.as_str()))
}

/// Identity of an official document that can independently support a rule.
pub fn official_document(value: &Value) -> Option<String> {
    official_document_key(&citation_url(Some(value))?)
}

/// How many independent documents the sources cite, and whether one is an aggregator.
pub fn evidence_coverage(sources: &Value) -> (usize, bool) {
    let mut documents = std::collections::HashSet::new();
    let mut cites_aggregator = false;
    for source in sources.as_array().into_iter().flatten() {
        let Some(url) = citation_url(source.get("url")) else {
            continue;
        };
        cites_aggregator |= is_aggregator(&url);
        documents.extend(official_document_key(&url));
    }
    (documents.len(), cites_aggregator)
}

/// The recorded reason a rule has one source, when it is well formed.
pub fn single_source_reason(value: &Value) -> Option<&'static str> {
    let object = value.as_object().filter(|object| object.len() == 2)?;
    let note = object.get("note")?.as_str()?;
    if js::trim(note).is_empty() {
        return None;
    }
    let reason = object.get("reason")?.as_str()?;
    REASONS.into_iter().find(|known| *known == reason)
}

fn empty_counts() -> Value {
    json!({
        "rules": 0,
        "oneIndependent": 0,
        "twoOrMoreIndependent": 0,
        "noIndependent": 0,
        "citesAggregator": 0,
        "singleSourceReasons": { "sole-publisher": 0, "second-source-unavailable": 0 },
    })
}

fn add(value: &mut Value, amount: u64) {
    *value = json!(value.as_u64().unwrap_or(0) + amount);
}

/// The source coverage of every registry under `root`, on the review day.
pub fn source_independence(root: &Path, checked_at: &str) -> Result<Value> {
    if !is_iso_date(&json!(checked_at)) {
        return Err(Error::new("Provide the review day as YYYY-MM-DD."));
    }
    let mut registries = Vec::new();
    let mut totals = empty_counts();
    for file in default_rule_files(root).map_err(|error| Error(error.message))? {
        let document: Value = serde_json::from_str(&std::fs::read_to_string(&file)?)?;
        let rules = document["rules"].as_array().cloned().unwrap_or_default();
        let mut counts = empty_counts();
        counts["rules"] = json!(rules.len());
        for rule in &rules {
            let (independent, cites_aggregator) = evidence_coverage(&rule["sources"]);
            let bucket = match independent {
                0 => "noIndependent",
                1 => "oneIndependent",
                _ => "twoOrMoreIndependent",
            };
            add(&mut counts[bucket], 1);
            add(&mut counts["citesAggregator"], u64::from(cites_aggregator));
            if let Some(reason) = single_source_reason(&rule["singleSource"]) {
                add(&mut counts["singleSourceReasons"][reason], 1);
            }
        }
        for key in [
            "rules",
            "oneIndependent",
            "twoOrMoreIndependent",
            "noIndependent",
            "citesAggregator",
        ] {
            add(&mut totals[key], counts[key].as_u64().unwrap_or(0));
        }
        for reason in REASONS {
            let amount = counts["singleSourceReasons"][reason].as_u64().unwrap_or(0);
            add(&mut totals["singleSourceReasons"][reason], amount);
        }
        let name = Path::new(&file)
            .file_name()
            .map(|name| name.to_string_lossy().into_owned());
        let mut row = json!({ "file": name });
        for (key, value) in counts.as_object().into_iter().flatten() {
            row[key] = value.clone();
        }
        registries.push(row);
    }
    Ok(json!({ "checkedAt": checked_at, "totals": totals, "registries": registries }))
}

/// A Markdown table of one report, or of a baseline and a later one.
pub fn render_source_coverage(baseline: &Value, after: Option<&Value>) -> String {
    let columns: Vec<&Value> = std::iter::once(baseline).chain(after).collect();
    let checked = |report: &Value| report["checkedAt"].as_str().unwrap_or_default().to_owned();
    let row = |label: &str, path: &[&str]| {
        let values: Vec<String> = columns
            .iter()
            .map(|report| {
                path.iter()
                    .fold(&report["totals"], |value, key| &value[*key])
                    .to_string()
            })
            .collect();
        format!("| {label} | {} |", values.join(" | "))
    };
    let later = after.map_or(String::new(), |after| {
        format!(" | After ({})", checked(after))
    });
    [
        format!("| Coverage | Baseline ({}){later} |", checked(baseline)),
        format!("| --- | {} |", vec!["---:"; columns.len()].join(" | ")),
        row("Rules", &["rules"]),
        row("One independent source", &["oneIndependent"]),
        row("Two or more independent sources", &["twoOrMoreIndependent"]),
        row("No independent source", &["noIndependent"]),
        row("Cite an aggregator", &["citesAggregator"]),
        row(
            "Sole publisher recorded",
            &["singleSourceReasons", "sole-publisher"],
        ),
        row(
            "Second source unavailable",
            &["singleSourceReasons", "second-source-unavailable"],
        ),
    ]
    .join("\n")
}

/// `source-independence <day> [root]`.
pub fn main(arguments: &[String]) -> Result<u8> {
    let day = arguments.first().map_or("", String::as_str);
    let root = arguments.get(1).map_or(".", String::as_str);
    let report = source_independence(Path::new(root), day)?;
    print!("{}", output::json_text(&report)?);
    Ok(0)
}
