//! `kubernetes-1.ts`, `kubernetes-2.ts` and `kubernetes-gates.ts`.

use super::super::html::{decode_entities, strip_html};
use super::super::{Context, FetchOptions, Importer, Output, iso_date};
use super::{drafted, list, put, read_text, text, utc_day, yaml, year_after};
use crate::js::{self, re};
use crate::recording::sha256;
use crate::sources::archive_reference::capture_day;
use crate::{Error, Result, output};
use chrono::Datelike;
use indexmap::{IndexMap, IndexSet};
use serde_json::{Value, json};
use std::path::Path;
use velella_ebb::rule_versions::kubernetes_rule_version;

pub const DEPRECATION_GUIDE_URL: &str =
    "https://kubernetes.io/docs/reference/using-api/deprecation-guide/";
const GUIDE_TITLE: &str = "Kubernetes Deprecated API Migration Guide";

/// Release, announcement date, title and URL. The date is the day on the announcement page.
const RELEASE_ANNOUNCEMENTS: [(&str, &str, &str, &str); 7] = [
    (
        "1.16",
        "2019-09-18",
        "Kubernetes 1.16: Custom Resources, Overhauled Metrics, and Volume Extensions",
        "https://kubernetes.io/blog/2019/09/18/kubernetes-1-16-release-announcement/",
    ),
    (
        "1.22",
        "2021-08-04",
        "Kubernetes 1.22: Reaching New Peaks",
        "https://kubernetes.io/blog/2021/08/04/kubernetes-1-22-release-announcement/",
    ),
    (
        "1.25",
        "2022-08-23",
        "Kubernetes v1.25: Combiner",
        "https://kubernetes.io/blog/2022/08/23/kubernetes-v1-25-release/",
    ),
    (
        "1.26",
        "2022-12-09",
        "Kubernetes v1.26: Electrifying",
        "https://kubernetes.io/blog/2022/12/09/kubernetes-v1-26-release/",
    ),
    (
        "1.27",
        "2023-04-11",
        "Kubernetes v1.27: Chill Vibes",
        "https://kubernetes.io/blog/2023/04/11/kubernetes-v1-27-release/",
    ),
    (
        "1.29",
        "2023-12-13",
        "Kubernetes v1.29: Mandala",
        "https://kubernetes.io/blog/2023/12/13/kubernetes-v1-29-release/",
    ),
    (
        "1.32",
        "2024-12-11",
        "Kubernetes v1.32: Penelope",
        "https://kubernetes.io/blog/2024/12/11/kubernetes-v1-32-release/",
    ),
];

const API_VERSION: &str = r"[a-z0-9][a-z0-9.-]*\/v\d+(?:alpha\d+|beta\d+)?";
const KIND: &str = r"[A-Z][A-Za-z0-9]*";
const RELEASE: &str = r"no longer served as of v(1\.\d+)";

#[derive(Clone)]
enum Replacement {
    Version {
        api_version: String,
        since: Option<String>,
    },
    Text(String),
}

#[derive(Clone)]
struct Removal {
    api_version: String,
    kind: String,
    release: String,
    replacement: Option<Replacement>,
}

fn guide_text(html: &str) -> String {
    js::squash_space(&decode_entities(&strip_html(html)))
        .replace(" .", ".")
        .replace(" ,", ",")
}

fn replacement_after(text: &str) -> Option<Replacement> {
    let migrate = js::known(
        &format!(
            r"^.{{0,400}}?Migrate manifests and API clients? to use the ({API_VERSION}|v\d+) API version(?:, available since (v1\.\d+))?"
        ),
        "",
    );
    if let Some(found) = js::first(&migrate, text) {
        return Some(Replacement::Version {
            api_version: js::group(&found, 1).to_owned(),
            since: found.get(2).map(|since| since.as_str().to_owned()),
        });
    }
    js::first(re!(r"^.{0,400}?Migrate to ([^.]+)\."), text)
        .map(|found| Replacement::Text(js::trim(js::group(&found, 1)).to_owned()))
}

/// Every removal the guide states, and how many statements they came from.
fn removals(text: &str) -> (Vec<Removal>, usize) {
    let list = |item: &str| format!("{item}(?:, (?:and )?{item}|,? and {item})*");
    let versions_of_kinds = js::known(
        &format!(
            r"The ({}) API versions? of ({}) (?:is|are) {RELEASE}",
            list(API_VERSION),
            list(KIND)
        ),
        "",
    );
    let kind_in_version = js::known(
        &format!(r"({KIND}) in the ({API_VERSION}) API version is {RELEASE}"),
        "",
    );
    // Each removal with where its statement starts and how long it is.
    let mut found: Vec<(Removal, usize, usize)> = Vec::new();
    let mut sentences = 0;
    let span = |captures: &js::Captures| {
        captures
            .get(0)
            .map_or((0, 0), |all| (all.start(), all.end() - all.start()))
    };
    let removal = |api_version: &str, kind: &str, release: &str| Removal {
        api_version: api_version.to_owned(),
        kind: kind.to_owned(),
        release: release.to_owned(),
        replacement: None,
    };
    for captures in js::matches(&versions_of_kinds, text) {
        sentences += 1;
        let (at, length) = span(&captures);
        let version = js::known(API_VERSION, "");
        let kind = js::known(KIND, "");
        for api_version in js::matches(&version, js::group(&captures, 1)) {
            for name in js::matches(&kind, js::group(&captures, 2)) {
                if js::group(&name, 0) == "And" {
                    continue;
                }
                let entry = removal(
                    js::group(&api_version, 0),
                    js::group(&name, 0),
                    js::group(&captures, 3),
                );
                found.push((entry, at, length));
            }
        }
    }
    for captures in js::matches(&kind_in_version, text) {
        sentences += 1;
        let (at, length) = span(&captures);
        let entry = removal(
            js::group(&captures, 2),
            js::group(&captures, 1),
            js::group(&captures, 3),
        );
        found.push((entry, at, length));
    }

    // The text after a statement, up to the next one, holds its replacement.
    let mut starts: Vec<usize> = found.iter().map(|(_, at, _)| *at).collect();
    starts.sort_unstable();
    starts.dedup();
    let found = found
        .into_iter()
        .map(|(mut removal, at, length)| {
            let next = starts
                .iter()
                .find(|start| **start > at)
                .copied()
                .unwrap_or(text.len());
            removal.replacement = text
                .get(at + length..next.max(at + length))
                .and_then(replacement_after);
            removal
        })
        .collect();
    (found, sentences)
}

fn replacement_text(removal: &Removal) -> Option<String> {
    Some(match removal.replacement.as_ref()? {
        Replacement::Text(text) => text.clone(),
        Replacement::Version { api_version, since } => {
            let since = since
                .as_ref()
                .map(|since| format!(", available since {since}"))
                .unwrap_or_default();
            format!("{api_version} {}{since}", removal.kind)
        }
    })
}

/// Follows the guide's documented second transition of the flow control resources.
fn flow_control_successor(removal: &Removal, all: &[Removal]) -> Removal {
    const GROUP: &str = "flowcontrol.apiserver.k8s.io";
    let Some(Replacement::Version { api_version, .. }) = &removal.replacement else {
        return removal.clone();
    };
    if removal.api_version != format!("{GROUP}/v1beta1")
        || *api_version != format!("{GROUP}/v1beta2")
    {
        return removal.clone();
    }
    let stable = all
        .iter()
        .find(|api| api.api_version == *api_version && api.kind == removal.kind)
        .and_then(|api| api.replacement.clone());
    match &stable {
        Some(Replacement::Version { api_version, .. }) if *api_version == format!("{GROUP}/v1") => {
            Removal {
                replacement: stable.clone(),
                ..removal.clone()
            }
        }
        _ => removal.clone(),
    }
}

fn announcement(
    release: &str,
) -> Option<&'static (&'static str, &'static str, &'static str, &'static str)> {
    RELEASE_ANNOUNCEMENTS.iter().find(|row| row.0 == release)
}

fn removal_rule(removal: &Removal) -> Option<Value> {
    let (group, rest) = removal.api_version.split_once('/')?;
    let version = rest.split('/').next().unwrap_or(rest);
    let semver = kubernetes_rule_version(version)?;
    let announced = announcement(&removal.release);
    let released = announced
        .map(|row| format!(", which was released on {}", row.1))
        .unwrap_or_default();
    let (kind, api_version, release) = (&removal.kind, &removal.api_version, &removal.release);
    let mut sources = vec![json!({ "title": GUIDE_TITLE, "url": DEPRECATION_GUIDE_URL })];
    if let Some((_, date, title, url)) = announced {
        sources.push(
            json!({ "title": format!("{title} (release announcement, {date})"), "url": url }),
        );
    }
    let mut rule = json!({
        "id": format!("kubernetes.{}.{}.{version}.removed", group.replace('.', "-"), kind.to_lowercase()),
        "ecosystem": "kubernetes",
        "purl": format!("pkg:generic/kubernetes/{group}/{kind}"),
        "vers": format!("vers:semver/{semver}"),
        "event": "removed",
        "title": format!("{kind} {api_version} is no longer served"),
        "summary": format!("The Kubernetes Deprecated API Migration Guide states that the {api_version} API version of {kind} is no longer served as of v{release}{released}."),
        "severity": "high",
        "sources": sources,
    });
    put(
        &mut rule,
        "replacement",
        replacement_text(removal).filter(|text| !text.is_empty()),
    );
    put(&mut rule, "deadline", announced.map(|row| row.1));
    Some(rule)
}

fn minor_number(minor: &str) -> u64 {
    minor
        .split('.')
        .nth(1)
        .and_then(|part| part.parse().ok())
        .unwrap_or(0)
}

/// The draft rules and notes of the migration guide page.
pub fn parse_deprecation_guide(html: &str) -> (Vec<Value>, Vec<String>) {
    let text = guide_text(html);
    let (found, sentences) = removals(&text);
    if found.is_empty() {
        let note = "No removal statements were found in the migration guide.";
        return (Vec::new(), vec![note.to_owned()]);
    }
    let rules: Vec<Value> = found
        .iter()
        .filter_map(|removal| removal_rule(&flow_control_successor(removal, &found)))
        .collect();
    let mut unknown: Vec<&str> = found
        .iter()
        .map(|entry| entry.release.as_str())
        .collect::<IndexSet<_>>()
        .into_iter()
        .filter(|release| announcement(release).is_none())
        .collect();
    unknown.sort_by_key(|release| minor_number(release));

    let mut notes = Vec::new();
    if !unknown.is_empty() {
        let releases: Vec<String> = unknown
            .iter()
            .map(|release| format!("v{release}"))
            .collect();
        notes.push(format!(
            "No verified release date for {}; those rules have no deadline until a row is added to RELEASE_ANNOUNCEMENTS.",
            releases.join(", ")
        ));
    }
    if rules.len() < found.len() {
        notes.push(format!(
            "{} API versions were skipped because their version is not in the vN, vNalphaM, or vNbetaM form.",
            found.len() - rules.len()
        ));
    }
    let stated = js::matches(re!(r"no longer served as of v1\.\d+"), &text).len();
    if stated > sentences {
        notes.push(format!(
            "{} removal statements do not match a known sentence form and were not drafted.",
            stated - sentences
        ));
    }
    (rules, notes)
}

fn html() -> FetchOptions {
    FetchOptions {
        accept: Some("text/html".to_owned()),
        ..FetchOptions::default()
    }
}

pub struct DeprecationGuide;

impl Importer for DeprecationGuide {
    fn id(&self) -> &str {
        "kubernetes-1"
    }
    fn ecosystem(&self) -> &str {
        "kubernetes"
    }
    fn description(&self) -> &str {
        "API versions the Kubernetes Deprecated API Migration Guide says are no longer served, one removed rule per group, kind, and version"
    }
    fn import(&self, context: &dyn Context) -> Result<Output> {
        let (rules, notes) =
            parse_deprecation_guide(&context.fetch_text(DEPRECATION_GUIDE_URL, &html())?);
        Ok(drafted(rules, notes))
    }
}

const RELEASES_URL: &str = "https://kubernetes.io/releases/";
const RELEASES_TITLE: &str = "Kubernetes release history";
const END_OF_LIFE_HEADER: &str = "Minor Version Final Patch Release End Of Life Date";
const RULES_TO_DRAFT: usize = 5;

/// `minor` and end-of-life date, ordered by minor.
fn ordered(lines: IndexMap<String, String>) -> Vec<(String, String)> {
    let mut lines: Vec<(String, String)> = lines.into_iter().collect();
    lines.sort_by_key(|(minor, _)| minor_number(minor));
    lines
}

fn end_of_life_lines(text: &str) -> Option<Vec<(String, String)>> {
    let start = text.find(END_OF_LIFE_HEADER)?;
    let mut lines = IndexMap::new();
    for row in js::matches(
        re!(r"\b(1\.\d+) (1\.\d+\.\d+) (\d{4}-\d{2}-\d{2})\b"),
        &text[start + END_OF_LIFE_HEADER.len()..],
    ) {
        if js::group(&row, 2).starts_with(&format!("{}.", js::group(&row, 1))) {
            lines.insert(js::group(&row, 1).to_owned(), js::group(&row, 3).to_owned());
        }
    }
    Some(ordered(lines))
}

fn maintained_lines(text: &str) -> Vec<(String, String)> {
    let pattern = re!(
        r"\b(1\.\d+) Latest Release: 1\.\d+\.\d+ \(released: \d{4}-\d{2}-\d{2} ?\) End of Life: (\d{4}-\d{2}-\d{2})\b"
    );
    ordered(
        js::matches(pattern, text)
            .iter()
            .map(|row| (js::group(row, 1).to_owned(), js::group(row, 2).to_owned()))
            .collect(),
    )
}

fn release_rule(minor: &str, end: &str, oldest: Option<&str>) -> Value {
    let next = format!("1.{}", minor_number(minor) + 1);
    let mut rule = json!({
        "id": format!("kubernetes.release.end-of-life-{minor}"),
        "ecosystem": "kubernetes",
        "purl": "pkg:generic/kubernetes",
        "vers": format!("vers:semver/>={minor}.0|<{next}.0"),
        "event": "end-of-life",
        "title": format!("Kubernetes {minor} is end-of-life"),
        "summary": format!("The Kubernetes release history lists Kubernetes {minor} as end-of-life on {end}; the release no longer receives security updates or bug fixes."),
        "severity": "high",
        "deadline": end,
        "sources": [{ "title": RELEASES_TITLE, "url": RELEASES_URL }],
    });
    put(
        &mut rule,
        "replacement",
        oldest.map(|oldest| format!("Kubernetes {oldest} or later")),
    );
    rule
}

fn scheduled_rule(minor: &str, end: &str, oldest: Option<&str>) -> Value {
    let mut rule = release_rule(minor, end, oldest);
    rule["event"] = json!("scheduled-end-of-life");
    rule["title"] = json!(format!("Kubernetes {minor} reaches end-of-life on {end}"));
    rule["summary"] = json!(format!(
        "The Kubernetes release history lists Kubernetes {minor} as supported until its end-of-life date of {end}; after that the release no longer receives security updates or bug fixes."
    ));
    rule["severity"] = json!("low");
    rule
}

pub struct Releases;

impl Importer for Releases {
    fn id(&self) -> &str {
        "kubernetes-2"
    }
    fn ecosystem(&self) -> &str {
        "kubernetes"
    }
    fn description(&self) -> &str {
        "Kubernetes minor releases that have reached their published end-of-life date, from the release history"
    }
    fn import(&self, context: &dyn Context) -> Result<Output> {
        let text = js::squash_space(&decode_entities(&strip_html(
            &context.fetch_text(RELEASES_URL, &html())?,
        )));
        let table = end_of_life_lines(&text).unwrap_or_default();
        if table.is_empty() {
            let note = "No usable end-of-life table was found in the Kubernetes release history.";
            return Ok(drafted(Vec::new(), vec![note.to_owned()]));
        }
        // Time decides: a line is ended when its published date is not after the run date.
        let today = iso_date(context.now());
        let ended: Vec<_> = table.iter().filter(|(_, end)| *end <= today).collect();
        let ended = &ended[ended.len().saturating_sub(RULES_TO_DRAFT)..];
        let maintained: Vec<_> = maintained_lines(&text)
            .into_iter()
            .filter(|(_, end)| *end > today)
            .collect();
        let oldest = maintained.first().map(|(minor, _)| minor.as_str());
        let horizon = year_after(context.now());
        let notes = vec![
            if maintained.is_empty() {
                "No maintained release lines were found; the drafts have no replacement.".to_owned()
            } else {
                let minors: Vec<&str> = maintained.iter().map(|(m, _)| m.as_str()).collect();
                format!("Supported release lines: {}.", minors.join(", "))
            },
            "The drafts describe Kubernetes releases, not API versions; no detector reads them yet."
                .to_owned(),
        ];
        let later = maintained
            .iter()
            .find(|(_, end)| *end > horizon)
            .or(maintained.last())
            .map(|(minor, _)| minor.as_str());
        let mut rules: Vec<Value> = ended
            .iter()
            .map(|(minor, end)| release_rule(minor, end, oldest))
            .collect();
        rules.extend(
            maintained
                .iter()
                .filter(|(_, end)| *end <= horizon)
                .map(|(minor, end)| scheduled_rule(minor, end, later)),
        );
        Ok(drafted(rules, notes))
    }
}

pub const GATE_FOLDER: &str =
    "content/en/docs/reference/command-line-tools-reference/feature-gates";
const REMOVED_PAGE: &str =
    "https://kubernetes.io/docs/reference/command-line-tools-reference/feature-gates-removed/";

/// Release announcements beyond [`RELEASE_ANNOUNCEMENTS`].
const GATE_RELEASES: [(&str, &str, &str); 8] = [
    (
        "1.28",
        "2023-08-15",
        "https://kubernetes.io/blog/2023/08/15/kubernetes-v1-28-release/",
    ),
    (
        "1.30",
        "2024-04-17",
        "https://kubernetes.io/blog/2024/04/17/kubernetes-v1-30-release/",
    ),
    (
        "1.31",
        "2024-08-13",
        "https://kubernetes.io/blog/2024/08/13/kubernetes-v1-31-release/",
    ),
    (
        "1.33",
        "2025-04-23",
        "https://kubernetes.io/blog/2025/04/23/kubernetes-v1-33-release/",
    ),
    (
        "1.34",
        "2025-08-27",
        "https://kubernetes.io/blog/2025/08/27/kubernetes-v1-34-release/",
    ),
    (
        "1.35",
        "2025-12-17",
        "https://kubernetes.io/blog/2025/12/17/kubernetes-v1-35-release/",
    ),
    (
        "1.36",
        "2026-04-22",
        "https://kubernetes.io/blog/2026/04/22/kubernetes-v1-36-release/",
    ),
    (
        "1.37",
        "2026-08-26",
        "https://kubernetes.io/blog/2026/08/26/kubernetes-v1-37-release/",
    ),
];

/// Exact replay timestamps verified against the release announcement URLs.
const RELEASE_CAPTURES: [(&str, &str); 13] = [
    ("1.25", "20260706020744"),
    ("1.26", "20261126180704"),
    ("1.27", "20261126180701"),
    ("1.28", "20261126180644"),
    ("1.29", "20261006075352"),
    ("1.30", "20261009190917"),
    ("1.31", "20261126180624"),
    ("1.32", "20260917111651"),
    ("1.33", "20261120120035"),
    ("1.34", "20261119191844"),
    ("1.35", "20261202140258"),
    ("1.36", "20261011160640"),
    ("1.37", "20261016153022"),
];

fn gate_release(release: &str) -> Option<(&'static str, &'static str)> {
    GATE_RELEASES
        .iter()
        .find(|row| row.0 == release)
        .map(|row| (row.1, row.2))
        .or_else(|| announcement(release).map(|row| (row.1, row.3)))
}

fn archive(source: &mut Value, url: &str, timestamp: Option<&str>) {
    if let Some(timestamp) = timestamp {
        source["archiveUrl"] = json!(format!("https://web.archive.org/web/{timestamp}id_/{url}"));
        source["archivedAt"] = json!(capture_day(timestamp));
    }
}

/// One feature gate page, `None` for another kind of page.
pub fn read_gate(file: &str, source: &str) -> Result<Option<Value>> {
    let front = js::first(re!(r"^---\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)"), source)
        .map(|found| js::group(&found, 1).to_owned())
        .ok_or_else(|| Error(format!("{file}: missing YAML front matter.")))?;
    let doc = yaml(&front)?;
    if doc["content_type"] != "feature_gate" {
        return Ok(None);
    }
    let name = text(&doc, "title");
    if !js::test(re!(r"^[A-Za-z][A-Za-z0-9]*$"), name)
        || !js::test(re!(r"^[A-Za-z0-9-]+\.md$"), file)
        || !doc["stages"].is_array()
    {
        return Err(Error(format!("{file}: invalid feature gate front matter.")));
    }
    if !doc["removed"].is_null() && !doc["removed"].is_boolean() {
        return Err(Error(format!("{name}: invalid removed flag.")));
    }
    let stages: Vec<Value> = list(&doc, "stages")
        .iter()
        .map(|stage| {
            let mut out = serde_json::Map::new();
            for key in ["stage", "defaultValue", "fromVersion", "toVersion"] {
                if let Some(value) = stage.get(key) {
                    out.insert(key.to_owned(), value.clone());
                }
            }
            Value::Object(out)
        })
        .collect();
    Ok(Some(json!({
        "name": name,
        "file": file,
        "sha256": sha256(source.as_bytes()),
        "removed": doc["removed"] == true,
        "stages": stages,
    })))
}

/// The gates of a local Kubernetes website checkout.
pub fn read_gate_directory(
    directory: &Path,
    website_commit: &str,
    commit_date: Option<&str>,
) -> Result<Value> {
    if !js::test(re!(r"^[a-f0-9]{40}$"), website_commit) {
        return Err(Error::new("Record a full Kubernetes website commit SHA."));
    }
    if commit_date.is_some_and(|date| !super::is_iso(date)) {
        return Err(Error::new("Record the website commit date as YYYY-MM-DD."));
    }
    let mut files = Vec::new();
    for entry in std::fs::read_dir(directory)? {
        let name = entry?.file_name().to_string_lossy().into_owned();
        if name.ends_with(".md") {
            files.push(name);
        }
    }
    files.sort_by(|a, b| js::cmp(a, b));
    let mut gates = Vec::new();
    for file in files {
        gates.extend(read_gate(&file, &read_text(&directory.join(&file))?)?);
    }
    if gates.is_empty() {
        return Err(Error::new(
            "No Kubernetes feature gate front matter in the selected directory.",
        ));
    }
    let names: IndexSet<String> = gates
        .iter()
        .map(|g| text(g, "name").to_lowercase())
        .collect();
    if names.len() != gates.len() {
        return Err(Error::new("Duplicate feature gate identifier."));
    }
    let mut snapshot = json!({ "websiteCommit": website_commit });
    put(&mut snapshot, "websiteCommitDate", commit_date);
    snapshot["gates"] = Value::Array(gates);
    Ok(snapshot)
}

/// Each removed gate with its boundary release, or why it cannot be drafted.
pub fn gate_removals(snapshot: &Value) -> Vec<Value> {
    list(snapshot, "gates")
        .iter()
        .filter(|gate| gate["removed"] == true)
        .map(|gate| {
            let last = list(gate, "stages").last();
            let minor = last
                .and_then(|stage| stage["toVersion"].as_str())
                .and_then(|to| js::first(re!(r"^1\.(0|[1-9]\d{0,2})$"), to))
                .and_then(|found| js::group(&found, 1).parse::<u64>().ok())
                .map(|minor| minor + 1);
            let release = minor.map(|minor| format!("1.{minor}"));
            let announced = release.as_deref().and_then(gate_release);
            let usable = last.is_some_and(|stage| {
                stage["defaultValue"].is_boolean()
                    && ["alpha", "beta", "stable", "ga", "deprecated"]
                        .contains(&text(stage, "stage").to_lowercase().as_str())
            });
            let reason = match minor {
                None => Some("No final Kubernetes minor in the source"),
                Some(minor) if minor < 25 => Some("Removed before Kubernetes 1.25"),
                _ if !usable => Some("Unusable final stage or default in the source"),
                _ if announced.is_none() => Some("No verified release announcement date"),
                _ => None,
            };
            let mut removal = json!({ "name": gate["name"], "file": gate["file"] });
            put(&mut removal, "last", last.cloned());
            put(&mut removal, "release", release);
            put(
                &mut removal,
                "announcement",
                announced.map(|(date, url)| json!({ "date": date, "url": url })),
            );
            put(&mut removal, "reason", reason);
            removal
        })
        .collect()
}

pub struct Gates {
    pub snapshot: Option<Value>,
}

impl Importer for Gates {
    fn id(&self) -> &str {
        "kubernetes-gates"
    }
    fn ecosystem(&self) -> &str {
        "kubernetes"
    }
    fn provenance_method(&self) -> &str {
        "upstream"
    }
    fn description(&self) -> &str {
        "Kubernetes feature-gate removals from pinned website front matter"
    }
    fn import(&self, context: &dyn Context) -> Result<Output> {
        let Some(snapshot) = &self.snapshot else {
            return Err(Error::new(
                "Provide --gate-website with a local checkout of the Kubernetes website.",
            ));
        };
        let commit = text(snapshot, "websiteCommit");
        let today = iso_date(context.now());
        let mut rules = Vec::new();
        let mut notes = Vec::new();
        for removal in gate_removals(snapshot) {
            let name = text(&removal, "name");
            let (file, release) = (text(&removal, "file"), text(&removal, "release"));
            let (last, announced) = (&removal["last"], &removal["announcement"]);
            if let Some(reason) = removal["reason"].as_str() {
                notes.push(format!("{name}: {reason}"));
                continue;
            }
            let stable = ["stable", "ga"].contains(&text(last, "stage").to_lowercase().as_str());
            let behavior = if stable {
                let state = if last["defaultValue"] == true {
                    "enabled"
                } else {
                    "disabled"
                };
                format!(" The graduated feature is always {state}.")
            } else {
                String::new()
            };
            let pinned = format!("kubernetes/website/{commit}/{GATE_FOLDER}/{file}");
            let mut removed = json!({
                "title": "Removed Kubernetes feature gates",
                "url": REMOVED_PAGE,
                "accessedAt": today,
            });
            archive(&mut removed, REMOVED_PAGE, Some("20261023091207"));
            let mut front = json!({
                "title": format!("{name} pinned website front matter"),
                "url": format!("https://github.com/kubernetes/website/blob/{commit}/{GATE_FOLDER}/{file}"),
                "accessedAt": today,
            });
            if let Some(date) = snapshot["websiteCommitDate"].as_str() {
                front["archiveUrl"] = json!(format!("https://raw.githubusercontent.com/{pinned}"));
                front["archivedAt"] = json!(date);
            }
            let url = text(announced, "url");
            let mut note = json!({
                "title": format!("Kubernetes {release} release announcement"),
                "url": url,
                "accessedAt": today,
            });
            let capture = RELEASE_CAPTURES.iter().find(|row| row.0 == release);
            archive(&mut note, url, capture.map(|row| row.1));
            rules.push(json!({
                "id": format!("kubernetes.feature-gate.{}.removed", name.to_lowercase()),
                "ecosystem": "kubernetes",
                "purl": format!("pkg:generic/kubernetes/feature-gate/{name}"),
                "vers": format!("vers:semver/>={release}.0"),
                "event": "removed",
                "severity": "high",
                "confidence": "likely",
                "confidenceNote": "Pinned Kubernetes front matter and release publication establish the removal boundary. Source archive verification is pending.",
                "deadline": announced["date"],
                "title": format!("{name} feature gate was removed"),
                "summary": format!("Kubernetes {release} no longer recognizes the {name} feature gate. Passing it to a component's feature-gates option fails startup.{behavior}"),
                "sources": [removed, front, note],
            }));
        }
        Ok(drafted(rules, notes))
    }
}

/// `kubernetes-gates <feature gate directory> <website commit> <output> [UTC commit date]`
pub fn gates_main(arguments: &[String]) -> Result<()> {
    let [directory, commit, out, rest @ ..] = arguments else {
        return Err(Error::new(
            "Usage: kubernetes-gates <feature gate directory> <website commit> <output> [UTC commit date]",
        ));
    };
    let snapshot = read_gate_directory(
        Path::new(directory),
        commit,
        rest.first().map(String::as_str),
    )?;
    output::write_file(Path::new(out), output::json_text(&snapshot)?)
}

/// The date of a Unix time, for the commit date of a website checkout.
pub(crate) fn unix_day(seconds: i64) -> Option<String> {
    let day = chrono::DateTime::from_timestamp(seconds, 0)?.date_naive();
    Some(super::iso(utc_day(
        i64::from(day.year()),
        i64::from(day.month0()),
        i64::from(day.day()),
    )))
}

/// The gate snapshot of a website checkout, pinned to its commit.
pub(super) fn read_website(website: &Path) -> Result<Value> {
    let git = |arguments: &[&str]| -> Result<String> {
        let output = std::process::Command::new("git")
            .arg("-C")
            .arg(website)
            .args(arguments)
            .output()?;
        if !output.status.success() {
            return Err(Error(format!(
                "git {} failed: {}",
                arguments.join(" "),
                String::from_utf8_lossy(&output.stderr)
            )));
        }
        Ok(String::from_utf8_lossy(&output.stdout).into_owned())
    };
    let commit = js::trim(&git(&["rev-parse", "HEAD"])?).to_owned();
    let changes = git(&[
        "status",
        "--porcelain",
        "--untracked-files=all",
        "--",
        GATE_FOLDER,
    ])?;
    if !js::trim(&changes).is_empty() {
        return Err(Error::new(
            "The Kubernetes gate directory must match its recorded website commit.",
        ));
    }
    let committed = git(&["show", "-s", "--format=%ct", &commit])?;
    let date = js::trim(&committed).parse().ok().and_then(unix_day);
    read_gate_directory(&website.join(GATE_FOLDER), &commit, date.as_deref())
}
