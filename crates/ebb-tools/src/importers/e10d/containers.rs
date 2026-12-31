//! `container.ts`, `container-tags.ts`, `container-tag-history.ts`, `container-tags-capture.ts`,
//! `image-variants.ts` and `container-lines.json`.

use super::super::diff::fingerprint;
use super::super::{Context, FetchOptions, Importer, Output, Redirect, fetch_json, iso_date, noon};
use super::{drafted, is_iso, iso, list, put, read_json, text, utc_day, year_after};
use crate::http::{LiveContext, Network, Transport};
use crate::js::{self, re};
use crate::recording::sha256;
use crate::sources::archive_reference::{
    has_archive_reference, matches_capture_source, replay_timestamp,
};
use crate::{Error, Result, output};
use indexmap::{IndexMap, IndexSet};
use serde_json::{Map, Value, json};
use std::path::{Path, PathBuf};
use velella_ebb::errors::EbbError;
use velella_ebb::registry::{deadline_for_version, is_component_rule};
use velella_ebb::types::registry::RegistryRule;
use velella_ebb::validate::js::{locale_compare, url};
use velella_ebb::vers::{normalize_vers, parse_vers, vers_contains, version_scheme};

fn ebb(error: EbbError) -> Error {
    Error(error.message)
}

/// `versContains(vers, version)`.
pub(crate) fn contains(vers: &str, version: &str) -> Result<bool> {
    vers_contains(&parse_vers(vers).map_err(ebb)?, version).map_err(ebb)
}

const NODEJS_SCHEDULE_URL: &str =
    "https://raw.githubusercontent.com/nodejs/Release/main/schedule.json";
const PYTHON_CYCLE_URL: &str = "https://peps.python.org/api/release-cycle.json";
const OFFICIAL_IMAGES_MASTER: &str =
    "https://raw.githubusercontent.com/docker-library/official-images/master/library";

/// The tag names listed in a docker-library `library/<image>` file.
pub fn official_tags(source: &str) -> IndexSet<String> {
    source
        .split('\n')
        .filter_map(|line| js::first(re!(r"^Tags:\s*(.+)$"), line.trim_end_matches('\r')))
        .flat_map(|found| {
            js::group(&found, 1)
                .split(',')
                .map(|tag| js::trim(tag).to_owned())
                .collect::<Vec<_>>()
        })
        .collect()
}

fn publishes(tags: &IndexSet<String>, line: &str) -> bool {
    tags.iter().any(|tag| {
        tag == line || tag.starts_with(&format!("{line}-")) || tag.starts_with(&format!("{line}."))
    })
}

fn migration(constraints: [&str; 2], command: &str, purpose: &str) -> Value {
    json!({
        "constraints": constraints,
        "steps": [
            {
                "id": "update-image-declaration",
                "title": "Update the base image",
                "instructions": "Change the reported FROM line or Compose image to a tag on a supported release line, and pin it to a digest if your policy requires.",
                "targets": "declaration",
            },
            {
                "id": "align-image-surfaces",
                "title": "Align other image references",
                "instructions": "Update other Dockerfiles, Compose files, CI service containers, and deployment manifests that use the same image so they agree.",
                "targets": "all",
            },
        ],
        "verification": [
            { "command": "docker build .", "purpose": "Build the image on the new base." },
            { "command": command, "purpose": purpose },
        ],
    })
}

fn node_migration() -> Value {
    migration(
        [
            "Keep the Dockerfile base image, Compose image, CI service containers, and the engines field in package.json on one supported Node.js release line.",
            "Confirm native modules and production dependencies support the target Node.js major.",
        ],
        "docker run --rm IMAGE node --version",
        "Confirm the container runs the intended Node.js version.",
    )
}

fn python_migration() -> Value {
    migration(
        [
            "Keep the base image, requires-python, CI matrices, and deployment runtimes on one supported Python release.",
            "Confirm binary wheels and dependencies support the target Python release; rebuild any virtual environment or wheel cache inside the image.",
        ],
        "docker run --rm IMAGE python --version",
        "Confirm the container runs the intended Python version.",
    )
}

struct NodeLine {
    major: u64,
    end: Option<String>,
    lts: Option<String>,
}

pub struct OfficialImages;

impl OfficialImages {
    fn node(
        &self,
        context: &dyn Context,
        today: &str,
        horizon: &str,
        rules: &mut Vec<Value>,
        notes: &mut Vec<String>,
    ) -> Result<()> {
        let options = FetchOptions::default();
        // "and older" is only true while every older line has ended too.
        let schedule = fetch_json(context, NODEJS_SCHEDULE_URL, &options)?;
        let tags = official_tags(
            &context.fetch_text(&format!("{OFFICIAL_IMAGES_MASTER}/node"), &options)?,
        );
        let sources = json!([
            { "title": "Node.js end-of-life releases", "url": "https://nodejs.org/en/about/eol" },
            { "title": "Node.js Release Working Group schedule", "url": "https://github.com/nodejs/Release/blob/main/schedule.json" },
        ]);
        let day = |value: &Value| value.as_str().filter(|d| is_iso(d)).map(str::to_owned);
        let empty = Map::new();
        let schedule = schedule.as_object().unwrap_or(&empty);
        let mut majors: Vec<NodeLine> = schedule
            .iter()
            .filter_map(|(name, entry)| {
                let found = js::first(re!(r"^v(\d+)$"), name)?;
                Some(NodeLine {
                    major: js::group(&found, 1).parse().ok()?,
                    end: day(&entry["end"]),
                    lts: entry["lts"].as_str().map(str::to_owned),
                })
            })
            .collect();
        majors.sort_by_key(|line| line.major);
        let live = |line: &NodeLine| line.end.as_deref().is_some_and(|end| end > today);
        let supported_lts = |line: &NodeLine| {
            live(line)
                && line
                    .lts
                    .as_deref()
                    .is_some_and(|lts| is_iso(lts) && lts <= today)
        };
        let first_supported = majors
            .iter()
            .find(|line| line.end.is_none() || live(line))
            .map(|line| line.major);
        let ended: Vec<&NodeLine> = majors
            .iter()
            .filter(|line| first_supported.is_some_and(|first| line.major < first))
            .collect();
        let lts = majors
            .iter()
            .find(|line| supported_lts(line))
            .map(|l| l.major);
        // An announced end within a year becomes a scheduled rule for that line (decision 0010).
        for line in &majors {
            let Some(end) = line.end.as_deref().filter(|e| *e > today && *e <= horizon) else {
                continue;
            };
            let major = line.major;
            let replacement = majors
                .iter()
                .find(|c| c.major > major && supported_lts(c))
                .map(|c| format!(", such as node:{}", c.major))
                .unwrap_or_default();
            rules.push(json!({
                "id": format!("container.node.eol-{major}-and-older"),
                "ecosystem": "container",
                "purl": "pkg:docker/library/node",
                "vers": format!("vers:semver/>={major}.0.0|<{}.0.0", major + 1),
                "event": "scheduled-end-of-life",
                "title": format!("Node.js image release line {major} reaches end-of-life on {end}"),
                "summary": format!("Node.js {major} is scheduled to stop receiving security and bug fixes on {end}, so images tagged with it will then be built on an unsupported runtime."),
                "severity": "low",
                "replacement": format!("A node image on a later supported release line{replacement}"),
                "deadline": end,
                "sources": sources,
                "migration": node_migration(),
            }));
        }
        let (Some(newest), Some(first)) = (ended.last(), first_supported) else {
            notes.push(
                "Node.js: no end-of-life release line could be drafted from the schedule."
                    .to_owned(),
            );
            return Ok(());
        };
        if ended.iter().any(|line| line.end.is_none()) {
            notes.push(
                "Node.js: no end-of-life release line could be drafted from the schedule."
                    .to_owned(),
            );
            return Ok(());
        }
        let deadline = ended.iter().filter_map(|line| line.end.as_deref()).max();
        let mut lines = Map::new();
        for (name, entry) in schedule {
            let Some(found) = js::first(re!(r"^v(\d+|0\.\d+)$"), name) else {
                continue;
            };
            let line = js::group(&found, 1);
            let major: Option<u64> = line.split('.').next().and_then(|m| m.parse().ok());
            if let Some(end) = day(&entry["end"]).filter(|end| end.as_str() <= today)
                && major.is_some_and(|major| major < first)
            {
                lines.insert(line.to_owned(), json!(end));
            }
        }
        // A JavaScript object lists integer keys first, in number order.
        let mut lines: Vec<(String, Value)> = lines.into_iter().collect();
        lines.sort_by_cached_key(|(key, _)| key.parse::<u32>().map_or((1, 0), |major| (0, major)));
        let lines: Map<String, Value> = lines.into_iter().collect();
        let newest = newest.major;
        rules.push(json!({
            "id": format!("container.node.eol-{newest}-and-older"),
            "ecosystem": "container",
            "purl": "pkg:docker/library/node",
            "vers": format!("vers:semver/<{first}.0.0"),
            "event": "end-of-life",
            "title": format!("Node.js image release lines {newest} and older are end-of-life"),
            "summary": "These Node.js release lines no longer receive security or bug fixes, so images tagged with them are built on an unsupported runtime.",
            "severity": "high",
            "replacement": format!("A node image on a supported release line, such as node:{}", lts.unwrap_or(first)),
            "deadline": deadline,
            "releaseLineDeadlines": lines,
            "sources": sources,
            "migration": node_migration(),
        }));
        let published: Vec<String> = ended
            .iter()
            .filter(|line| publishes(&tags, &line.major.to_string()))
            .map(|line| line.major.to_string())
            .collect();
        if !published.is_empty() {
            notes.push(format!(
                "Node.js lines {} are end-of-life but still have tags in the Docker Official Images file; a published tag does not make a line supported.",
                published.join(", ")
            ));
        }
        Ok(())
    }

    /// The newest ended line, if every older line has ended too.
    fn python(
        &self,
        context: &dyn Context,
        today: &str,
        horizon: &str,
        rules: &mut Vec<Value>,
        notes: &mut Vec<String>,
    ) -> Result<()> {
        let options = FetchOptions::default();
        let cycle = fetch_json(context, PYTHON_CYCLE_URL, &options)?;
        let tags = official_tags(
            &context.fetch_text(&format!("{OFFICIAL_IMAGES_MASTER}/python"), &options)?,
        );
        let sources = json!([
            { "title": "Status of Python versions", "url": "https://devguide.python.org/versions/" },
            { "title": "Python release cycle (machine-readable)", "url": PYTHON_CYCLE_URL },
        ]);
        let mut lines: Vec<(u64, u64, &str, &Value)> = cycle
            .as_object()
            .into_iter()
            .flatten()
            .filter_map(|(name, entry)| {
                let found = js::first(re!(r"^(\d+)\.(\d+)$"), name)?;
                Some((
                    js::group(&found, 1).parse().ok()?,
                    js::group(&found, 2).parse().ok()?,
                    name.as_str(),
                    entry,
                ))
            })
            .collect();
        lines.sort_by_key(|line| (line.0, line.1));
        let day = |entry: &Value| {
            entry["end_of_life"]
                .as_str()
                .filter(|d| is_iso(d))
                .map(str::to_owned)
        };
        let is_ended = |entry: &Value| {
            entry["status"] == "end-of-life" || day(entry).is_some_and(|end| end.as_str() <= today)
        };
        let first_live = lines
            .iter()
            .find(|line| !is_ended(line.3))
            .map(|line| (line.0, line.1));
        let ended: Vec<_> = lines
            .iter()
            .filter(|line| first_live.is_some_and(|first| (line.0, line.1) < first))
            .collect();
        for &(major, minor, name, entry) in &lines {
            let end = text(entry, "end_of_life");
            let month_end = if js::test(re!(r"^\d{4}-\d{2}$"), end) {
                let year = end[..4].parse().unwrap_or(0);
                let month: i64 = end[5..7].parse().unwrap_or(0);
                Some(iso(utc_day(year, month, 0)))
            } else {
                day(entry)
            };
            let Some(end) = month_end
                .filter(|end| !is_ended(entry) && end.as_str() > today && end.as_str() <= horizon)
            else {
                continue;
            };
            rules.push(json!({
                "id": format!("container.python.eol-{name}-and-older"),
                "ecosystem": "container",
                "purl": "pkg:docker/library/python",
                "vers": format!("vers:semver/>={major}.{minor}.0|<{major}.{}.0", minor + 1),
                "event": "scheduled-end-of-life",
                "title": format!("Python image release line {name} reaches end-of-life on {end}"),
                "summary": format!("Python {name} is scheduled to stop receiving security fixes from the Python core team on {end}, so images tagged with it will then be built on an unsupported runtime."),
                "severity": "low",
                "replacement": "A python image on a later supported release line",
                "deadline": end,
                "sources": sources,
                "migration": python_migration(),
            }));
        }
        let newest = ended.last();
        let (Some(newest), Some(first), Some(end)) =
            (newest, first_live, newest.and_then(|line| day(line.3)))
        else {
            notes.push(
                "Python: no end-of-life release line could be drafted from the release cycle."
                    .to_owned(),
            );
            return Ok(());
        };
        let deadlines: Map<String, Value> = ended
            .iter()
            .filter_map(|line| {
                let end = day(line.3).filter(|end| end.as_str() <= today)?;
                Some((line.2.to_owned(), json!(end)))
            })
            .collect();
        let name = newest.2;
        rules.push(json!({
            "id": format!("container.python.eol-{name}-and-older"),
            "ecosystem": "container",
            "purl": "pkg:docker/library/python",
            "vers": format!("vers:semver/<{}.{}.0", first.0, first.1),
            "event": "end-of-life",
            "title": format!("Python image release lines {name} and older are end-of-life"),
            "summary": "These Python release lines no longer receive security or bug fixes from the Python core team.",
            "severity": "high",
            "replacement": "A python image on a supported release line",
            "deadline": end,
            "releaseLineDeadlines": deadlines,
            "sources": sources,
            "migration": python_migration(),
        }));
        let published: Vec<&str> = ended
            .iter()
            .filter(|line| publishes(&tags, line.2))
            .map(|line| line.2)
            .collect();
        if !published.is_empty() {
            notes.push(format!(
                "Python lines {} are end-of-life but still have tags in the Docker Official Images file; a published tag does not make a line supported.",
                published.join(", ")
            ));
        }
        Ok(())
    }
}

impl Importer for OfficialImages {
    fn id(&self) -> &str {
        "container-official-images"
    }
    fn ecosystem(&self) -> &str {
        "container"
    }
    fn description(&self) -> &str {
        "End-of-life release lines of the Node.js and Python official images, from the vendors' own schedules; the Docker Official Images files only say which lines still have published tags"
    }
    fn import(&self, context: &dyn Context) -> Result<Output> {
        let today = iso_date(context.now());
        let horizon = year_after(context.now());
        let mut rules = Vec::new();
        let mut notes = Vec::new();
        self.node(context, &today, &horizon, &mut rules, &mut notes)?;
        self.python(context, &today, &horizon, &mut rules, &mut notes)?;
        notes.push("PostgreSQL, MySQL, and Ruby image rules have no machine-readable vendor source and stay hand-written.".to_owned());
        Ok(drafted(rules, notes))
    }
}

const REPOSITORY: &str = "https://github.com/docker-library/official-images";
const API: &str = "https://api.github.com/repos/docker-library/official-images";
const RAW: &str = "https://raw.githubusercontent.com/docker-library/official-images";
pub const POLICY_PATH: &str = "tools/importers/selection/official-images-policy.json";
pub const HISTORY_PATH: &str = "tools/importers/selection/official-image-tag-history.json";
const MAPPINGS_PATH: &str = "tools/importers/container-lines.json";

fn image_name(name: &str) -> bool {
    js::test(re!(r"^[a-z0-9]+(?:[._-][a-z0-9]+)*$"), name)
}

fn is_commit(value: &str) -> bool {
    js::test(re!(r"^[0-9a-f]{40}$"), value)
}

/// The `key: value` blocks of a docker-library file, with continuation lines joined.
pub fn parse_fields(source: &str) -> Result<Vec<IndexMap<String, String>>> {
    let mut entries = Vec::new();
    let mut entry: IndexMap<String, String> = IndexMap::new();
    let mut previous = String::new();
    for line in source.split('\n') {
        let line = line.strip_suffix('\r').unwrap_or(line);
        if line.starts_with('#') {
            continue;
        }
        if js::trim(line).is_empty() {
            if !entry.is_empty() {
                entries.push(std::mem::take(&mut entry));
            }
            previous.clear();
            continue;
        }
        if line.starts_with(js::is_space) && !previous.is_empty() {
            if let Some(value) = entry.get_mut(&previous) {
                *value = format!("{value} {}", js::trim(line));
            }
            continue;
        }
        let field = js::first(re!(r"^([A-Za-z][A-Za-z0-9-]*):\s*(.*)$"), line)
            .ok_or_else(|| Error(format!("Invalid Docker library field: {line}")))?;
        let key = js::group(&field, 1).to_lowercase();
        if entry.contains_key(&key) {
            return Err(Error(format!("Repeated Docker library field: {key}")));
        }
        entry.insert(key.clone(), js::trim(js::group(&field, 2)).to_owned());
        previous = key;
    }
    if !entry.is_empty() {
        entries.push(entry);
    }
    Ok(entries)
}

/// A comma separated field whose items all match `pattern`.
pub fn field_list(value: Option<&str>, pattern: &fancy_regex::Regex) -> Result<Vec<String>> {
    let Some(value) = value else {
        return Ok(Vec::new());
    };
    let items: Vec<String> = value.split(',').map(|i| js::trim(i).to_owned()).collect();
    if items.iter().any(|item| !js::test(pattern, item)) {
        return Err(Error(format!("Invalid Docker library list: {value}")));
    }
    Ok(items)
}

pub fn official_image_url(name: &str, commit: &str) -> String {
    format!("{REPOSITORY}/blob/{commit}/library/{name}")
}

/// The Git blob id of a file's text.
pub fn library_blob(source: &str) -> String {
    sha1(
        format!("blob {}\0", source.len()).as_bytes(),
        source.as_bytes(),
    )
}

/// SHA-1, which only names Git blobs here; `sha2` is the approved hash crate and has no SHA-1.
fn sha1(header: &[u8], body: &[u8]) -> String {
    let mut state: [u32; 5] = [
        0x6745_2301,
        0xEFCD_AB89,
        0x98BA_DCFE,
        0x1032_5476,
        0xC3D2_E1F0,
    ];
    let mut data = [header, body].concat();
    let bits = (data.len() as u64) * 8;
    data.push(0x80);
    while data.len() % 64 != 56 {
        data.push(0);
    }
    data.extend_from_slice(&bits.to_be_bytes());
    for chunk in data.as_chunks::<64>().0 {
        let mut words = [0_u32; 80];
        for (word, bytes) in words.iter_mut().zip(chunk.as_chunks::<4>().0) {
            *word = u32::from_be_bytes([bytes[0], bytes[1], bytes[2], bytes[3]]);
        }
        for i in 16..80 {
            words[i] = (words[i - 3] ^ words[i - 8] ^ words[i - 14] ^ words[i - 16]).rotate_left(1);
        }
        let [mut a, mut b, mut c, mut d, mut e] = state;
        for (i, word) in words.iter().enumerate() {
            let (f, k) = match i {
                0..20 => ((b & c) | (!b & d), 0x5A82_7999),
                20..40 => (b ^ c ^ d, 0x6ED9_EBA1),
                40..60 => ((b & c) | (b & d) | (c & d), 0x8F1B_BCDC),
                _ => (b ^ c ^ d, 0xCA62_C1D6),
            };
            let next = a
                .rotate_left(5)
                .wrapping_add(f)
                .wrapping_add(e)
                .wrapping_add(k)
                .wrapping_add(*word);
            (e, d, c, b, a) = (d, c, b.rotate_left(30), a, next);
        }
        for (slot, value) in state.iter_mut().zip([a, b, c, d, e]) {
            *slot = slot.wrapping_add(value);
        }
    }
    state.iter().map(|word| format!("{word:08x}")).collect()
}

/// `{tag, version}` of every alias whose declaring blocks all prove one product version.
pub fn observed_tags(source: &str, name: &str) -> Result<Vec<Value>> {
    let blocks = parse_fields(source)?;
    let missing = || Error::new("Missing Docker library blocks.");
    let (defaults, blocks) = blocks.split_first().ok_or_else(missing)?;
    if !defaults.contains_key("maintainers") || blocks.is_empty() {
        return Err(missing());
    }
    let tag_name = re!(r"^[\w][\w.-]{0,127}$");
    let stable = re!(r"^(\d+)(?:\.(\d+)(?:\.(\d+))?)?(?:-([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?$");
    let development = re!(
        r"(?:^|[.-])(?:alpha|beta|rc|ea|preview|snapshot)[0-9]*(?:$|[.-])",
        "i"
    );
    let stable_parts = |tag: &str| -> Option<(String, String, String)> {
        let found = js::first(stable, tag)?;
        (!js::test(development, js::group(&found, 4))).then(|| {
            (
                js::group(&found, 1).to_owned(),
                js::group(&found, 2).to_owned(),
                js::group(&found, 3).to_owned(),
            )
        })
    };
    let vendor_version = |tag: &str| {
        let pattern = match name {
            "eclipse-temurin" => re!(r"^(\d+\.\d+\.\d+)(?:\.\d+)?_\d+(?:-|$)"),
            "azul-zulu" => {
                re!(r"^\d+\.\d+(?:\.\d+)?-(\d+\.\d+\.\d+)(?:\.\d+)?-(?:jdk|jre)(?:-|$)")
            }
            _ => return None,
        };
        js::first(pattern, tag).map(|found| js::group(&found, 1).to_owned())
    };
    let mut claims: IndexMap<String, IndexSet<Option<String>>> = IndexMap::new();
    for block in blocks {
        let get = |key: &str| block.get(key).map(String::as_str);
        let tags = field_list(get("tags"), tag_name)?;
        if tags.is_empty() {
            return Err(Error::new("Missing Tags in Docker library block."));
        }
        let mut aliases: IndexSet<String> = tags.into_iter().collect();
        aliases.extend(field_list(get("sharedtags"), tag_name)?);
        let versions: IndexSet<String> = aliases
            .iter()
            .filter_map(|tag| {
                if let Some(version) = vendor_version(tag) {
                    return Some(version);
                }
                let (major, minor, patch) = stable_parts(tag)?;
                if !patch.is_empty() {
                    return Some(format!("{major}.{minor}.{patch}"));
                }
                (name == "postgres"
                    && !minor.is_empty()
                    && major.parse::<u64>().is_ok_and(|m| m >= 10))
                .then(|| format!("{major}.{minor}.0"))
            })
            .collect();
        for tag in &aliases {
            if stable_parts(tag).is_none() {
                continue;
            }
            let prefix = tag.split('-').next().unwrap_or_default();
            let matches: Vec<&String> = versions
                .iter()
                .filter(|v| *v == prefix || v.starts_with(&format!("{prefix}.")))
                .collect();
            claims
                .entry(tag.clone())
                .or_default()
                .insert((matches.len() == 1).then(|| matches[0].clone()));
        }
    }
    claims.sort_by(|left, _, right, _| locale_compare(left, right));
    Ok(claims
        .into_iter()
        .filter_map(|(tag, versions)| {
            let version = versions.first()?.as_ref().filter(|_| versions.len() == 1)?;
            Some(json!({ "tag": tag, "version": version }))
        })
        .collect())
}

pub fn validate_image_selection(selection: &Value) -> Result<()> {
    let images = list(selection, "images");
    let names: IndexSet<&str> = images.iter().map(|i| text(i, "name")).collect();
    let invalid = |entry: &Value| {
        let status = text(entry, "status");
        let bad_url = if status == "none" {
            !entry["url"].is_null() || text(entry, "reason").is_empty()
        } else {
            let link = text(entry, "url");
            !link.starts_with("https://")
                || link.contains("endoflife.date")
                || (status != "linked" && (status != "policy" || text(entry, "reason").is_empty()))
        };
        !image_name(text(entry, "name")) || !is_commit(text(entry, "blob")) || bad_url
    };
    if !is_commit(text(selection, "commit"))
        || !is_iso(text(selection, "observedAt"))
        || names.len() != images.len()
        || images.iter().any(invalid)
    {
        return Err(Error::new(
            "Invalid Docker Official Images vendor selection.",
        ));
    }
    Ok(())
}

fn typed(rule: &Value) -> Result<RegistryRule> {
    Ok(serde_json::from_value(rule.clone())?)
}

fn by_id(rules: &[Value]) -> IndexMap<&str, &Value> {
    rules.iter().map(|rule| (text(rule, "id"), rule)).collect()
}

fn has_url(urls: &Value, url: &Value) -> bool {
    urls.as_array().is_some_and(|urls| urls.contains(url))
}

pub fn check_mappings(selection: &Value, mappings: &Value, rules: &[Value]) -> Result<()> {
    let rules = by_id(rules);
    let linked: Vec<&str> = list(selection, "images")
        .iter()
        .filter(|image| image["status"] == "linked")
        .map(|image| text(image, "name"))
        .collect();
    if mappings.as_object().map_or(0, Map::len) != linked.len() {
        return Err(Error::new("Linked image list differs from the mappings."));
    }
    for name in linked {
        let mapping = &mappings[name];
        if list(mapping, "ruleIds").is_empty()
            || text(mapping, "note").is_empty()
            || list(mapping, "sourceUrls").is_empty()
            || !["major", "minor"].contains(&text(mapping, "precision"))
        {
            return Err(Error(format!("Missing release mapping for {name}.")));
        }
        for id in list(mapping, "ruleIds") {
            let id = id.as_str().unwrap_or_default();
            let valid = match rules.get(id) {
                Some(rule) => {
                    rule["purl"] == mapping["purl"]
                        && rule["ecosystem"] == mapping["registry"]
                        && is_component_rule(&typed(rule)?)
                        && list(rule, "sources")
                            .iter()
                            .any(|s| has_url(&mapping["sourceUrls"], &s["url"]))
                }
                None => false,
            };
            if !valid {
                return Err(Error(format!(
                    "Invalid product rule mapping for {name}: {id}."
                )));
            }
        }
    }
    Ok(())
}

pub fn collect_image_tags(context: &dyn Context, selection: &Value, commit: &str) -> Result<Value> {
    validate_image_selection(selection)?;
    if !is_commit(commit) {
        return Err(Error::new("Expected a full Docker Official Images commit."));
    }
    let options = FetchOptions {
        redirect: Some(Redirect::SameOrigin),
        ..FetchOptions::default()
    };
    let tree = fetch_json(
        context,
        &format!("{API}/git/trees/{commit}?recursive=1"),
        &options,
    )?;
    if tree["truncated"] == true {
        return Err(Error::new("Docker Official Images tree is incomplete."));
    }
    let official: IndexMap<&str, &str> = list(&tree, "tree")
        .iter()
        .filter(|entry| entry["type"] == "blob")
        .filter_map(|entry| {
            let name = text(entry, "path").strip_prefix("library/")?;
            Some((name, text(entry, "sha")))
        })
        .collect();
    let images = list(selection, "images");
    let known: IndexSet<&str> = images.iter().map(|i| text(i, "name")).collect();
    let mut added: Vec<&str> = official
        .keys()
        .copied()
        .filter(|name| !known.contains(name))
        .collect();
    added.sort_by(|a, b| js::cmp(a, b));
    let removed: Vec<&str> = images
        .iter()
        .map(|i| text(i, "name"))
        .filter(|name| !official.contains_key(name))
        .collect();
    if commit == text(selection, "commit")
        && (!added.is_empty()
            || !removed.is_empty()
            || images
                .iter()
                .any(|i| official.get(text(i, "name")) != Some(&text(i, "blob"))))
    {
        return Err(Error::new(
            "Docker Official Images tree differs from the pinned selection.",
        ));
    }
    let mut files = Vec::new();
    for image in images {
        let name = text(image, "name");
        let Some(&blob) = official.get(name).filter(|_| image["status"] != "none") else {
            continue;
        };
        let body = context.fetch_text(
            &format!("{RAW}/{commit}/library/{name}"),
            &FetchOptions::default(),
        )?;
        if library_blob(&body) != blob {
            return Err(Error(format!(
                "Docker Official Images blob mismatch for {name}."
            )));
        }
        files.push(json!({ "name": name, "blob": blob, "tags": observed_tags(&body, name)? }));
    }
    let notes: Vec<String> = added
        .iter()
        .map(|name| format!("{name}: new official image awaiting a vendor policy review."))
        .chain(
            removed
                .iter()
                .map(|name| format!("{name}: absent from the current official image inventory.")),
        )
        .collect();
    Ok(json!({
        "commit": commit,
        "observedAt": iso_date(context.now()),
        "files": files,
        "notes": notes,
    }))
}

/// A headline deadline is only exact when the product rule covers one full mapped line.
fn linked_deadline(rule: &Value, version: &str, mapping: &Value) -> Result<Option<String>> {
    let typed = typed(rule)?;
    if !rule["releaseLineDeadlines"].is_null() {
        return Ok(deadline_for_version(&typed, version));
    }
    let range = parse_vers(text(rule, "vers")).map_err(ebb)?;
    let mut parts = version.split('.').map(|p| p.parse::<u64>().unwrap_or(0));
    let major = parts.next().unwrap_or(0);
    let minor = parts.next().unwrap_or(0);
    let whole = mapping["precision"] == "major";
    let first = format!("{major}.{}.0", if whole { 0 } else { minor });
    let next = if whole {
        format!("{}.0.0", major + 1)
    } else {
        mapping["nextLine"][format!("{major}.{minor}")]
            .as_str()
            .map_or_else(|| format!("{major}.{}.0", minor + 1), str::to_owned)
    };
    let compare = version_scheme(&range.scheme).map_err(ebb)?.compare;
    let constraints = serde_json::to_value(&range.constraints)?;
    let bound = |index: usize, comparator: &str, version: &str| -> Result<bool> {
        let constraint = &constraints[index];
        Ok(constraint["comparator"] == comparator
            && compare(text(constraint, "version"), version).map_err(ebb)? == 0)
    };
    Ok(
        (range.constraints.len() == 2 && bound(0, ">=", &first)? && bound(1, "<", &next)?)
            .then(|| rule["deadline"].as_str().map(str::to_owned))
            .flatten(),
    )
}

fn linked_claim(
    mapping: &Value,
    rules: &IndexMap<&str, &Value>,
    version: &str,
    today: &str,
) -> Result<Option<(Value, Value)>> {
    let mut candidates: Vec<(Value, Value)> = Vec::new();
    for id in list(mapping, "ruleIds") {
        let id = id.as_str().unwrap_or_default();
        let Some(&rule) = rules.get(id) else { continue };
        if !["end-of-life", "end-of-support"].contains(&text(rule, "event"))
            || !contains(text(rule, "vers"), version)?
        {
            continue;
        }
        let deadline = linked_deadline(rule, version, mapping)?;
        let source = list(rule, "sources")
            .iter()
            .find(|s| has_url(&mapping["sourceUrls"], &s["url"]));
        let (Some(deadline), Some(source)) = (deadline, source) else {
            continue;
        };
        if deadline.as_str() > today {
            continue;
        }
        candidates.push((
            json!({ "id": id, "title": rule["title"], "event": rule["event"], "deadline": deadline }),
            json!({ "title": source["title"], "url": source["url"] }),
        ));
    }
    let agree = candidates.first().is_some_and(|first| {
        candidates.iter().all(|(claim, _)| {
            claim["event"] == first.0["event"] && claim["deadline"] == first.0["deadline"]
        })
    });
    Ok(agree.then(|| candidates.swap_remove(0)))
}

/// Matches the actual release of each declaring block before choosing a variant tag.
pub fn ended_image_lines(
    snapshot: &Value,
    mappings: &Value,
    rules: &[Value],
) -> Result<Vec<Value>> {
    let rules = by_id(rules);
    let today = text(snapshot, "observedAt");
    let mut lines: IndexMap<String, Value> = IndexMap::new();
    for file in list(snapshot, "files") {
        let name = text(file, "name");
        let mapping = mappings.get(name);
        for tag in list(file, "tags") {
            let version = text(tag, "version");
            if name == "postgres"
                && version
                    .split('.')
                    .next()
                    .and_then(|m| m.parse::<u64>().ok())
                    .is_some_and(|m| m < 10)
            {
                continue;
            }
            let parts = if mapping.is_some_and(|m| m["precision"] == "major") {
                1
            } else {
                2
            };
            let line = version.split('.').take(parts).collect::<Vec<_>>().join(".");
            let evidence = match mapping {
                Some(mapping) => linked_claim(mapping, &rules, version, today)?,
                None => {
                    let manual = match line.as_str() {
                        "8.5" if name == "tomcat" => {
                            Some(("2024-03-31", "https://tomcat.apache.org/tomcat-85-eol.html"))
                        }
                        "10.0" if name == "tomcat" => Some((
                            "2022-10-31",
                            "https://tomcat.apache.org/tomcat-10.0-eol.html",
                        )),
                        _ => None,
                    };
                    let title = format!("Apache Tomcat {line}.x end of life");
                    manual.filter(|m| today >= m.0).map(|(deadline, url)| {
                        (
                            json!({
                                "id": format!("apache.tomcat.end-of-life-{line}"),
                                "title": title,
                                "event": "end-of-life",
                                "deadline": deadline,
                            }),
                            json!({ "title": title, "url": url }),
                        )
                    })
                }
            };
            let Some((claim, source)) = evidence else {
                continue;
            };
            let key = format!(
                "{name}:{line}:{}:{}",
                text(&claim, "event"),
                text(&claim, "deadline")
            );
            let entry = lines.entry(key).or_insert_with(|| {
                json!({ "name": name, "line": line, "tags": [], "claim": claim, "source": source })
            });
            if let Some(tags) = entry["tags"].as_array_mut() {
                tags.push(tag.clone());
            }
        }
    }
    Ok(lines.into_values().collect())
}

fn covers(rule: &Value, tags: &[Value]) -> Result<bool> {
    for tag in tags {
        if contains(text(rule, "vers"), text(tag, "tag"))? {
            return Ok(true);
        }
    }
    Ok(false)
}

pub fn existing_image_rules<'a>(entry: &Value, rules: &'a [Value]) -> Result<Vec<&'a Value>> {
    let purl = format!("pkg:docker/library/{}", text(entry, "name"));
    let mut found = Vec::new();
    for rule in rules {
        if rule["purl"] == purl
            && is_component_rule(&typed(rule)?)
            && ["end-of-life", "end-of-support"].contains(&text(rule, "event"))
            && covers(rule, list(entry, "tags"))?
        {
            found.push(rule);
        }
    }
    Ok(found)
}

/// Loose semver compares aliases like 8.0-apache and 8-apache as equal.
fn zero_minor(tag: &str) -> bool {
    js::test(re!(r"^\d+\.0(?:\.0)?(?:-|$)"), tag)
}

pub fn draft_ended_image_lines(
    snapshot: &Value,
    lines: &[Value],
    existing: &[Value],
) -> Result<(Vec<Value>, Vec<String>)> {
    let mut rules = Vec::new();
    let mut notes: Vec<String> = list(snapshot, "notes")
        .iter()
        .filter_map(|note| note.as_str().map(str::to_owned))
        .collect();
    let commit = text(snapshot, "commit");
    let compare = version_scheme("semver").map_err(ebb)?.compare;
    for (index, entry) in lines.iter().enumerate() {
        let (name, line) = (text(entry, "name"), text(entry, "line"));
        let (claim, source, tags) = (&entry["claim"], &entry["source"], list(entry, "tags"));
        let id = format!("container.{name}.tags-{line}");
        let coverage: Vec<&Value> = existing_image_rules(entry, existing)?
            .into_iter()
            .filter(|rule| rule["id"] != id)
            .collect();
        let mut uncovered = Vec::new();
        for tag in tags {
            let tag = text(tag, "tag");
            let mut covered = false;
            for rule in &coverage {
                covered |= contains(text(rule, "vers"), tag)?;
            }
            if !covered {
                uncovered.push(tag);
            }
        }
        let distinct: Vec<&str> = uncovered
            .iter()
            .copied()
            .filter(|tag| !zero_minor(tag))
            .collect();
        if distinct.len() != uncovered.len() {
            notes.push(format!(
                "{name}:{line}: {} tag spellings compare equal to a major-only alias and await exact tag matching.",
                uncovered.len() - distinct.len()
            ));
        }
        let mut disagrees = false;
        for rule in &coverage {
            if rule["event"] != claim["event"] {
                disagrees = true;
                break;
            }
            let typed = typed(rule)?;
            for tag in tags {
                let tag = text(tag, "tag");
                if contains(text(rule, "vers"), tag)?
                    && deadline_for_version(&typed, tag).as_deref() != claim["deadline"].as_str()
                {
                    disagrees = true;
                }
            }
        }
        if disagrees {
            let ids: Vec<&str> = coverage.iter().map(|rule| text(rule, "id")).collect();
            notes.push(format!(
                "{name}:{line}: existing {} disagrees with {} ({}, {}); keep the reviewed rules.",
                ids.join(", "),
                text(claim, "id"),
                text(claim, "event"),
                text(claim, "deadline")
            ));
            continue;
        }
        if distinct.is_empty() {
            continue;
        }
        if lines.iter().enumerate().any(|(other, o)| {
            other != index && o["name"] == entry["name"] && o["line"] == entry["line"]
        }) {
            notes.push(format!(
                "{name}:{line}: product rules give multiple dates within the line; separate version evidence needs review."
            ));
            continue;
        }
        let mut sorted = distinct.clone();
        sorted.sort_by(|a, b| compare(a, b).unwrap_or(0).cmp(&0));
        let mut constraints: Vec<&str> = Vec::new();
        for (at, tag) in sorted.iter().enumerate() {
            if at == 0 || compare(sorted[at - 1], tag).map_err(ebb)? != 0 {
                constraints.push(tag);
            }
        }
        let vers =
            normalize_vers(&format!("vers:semver/{}", constraints.join("|"))).map_err(ebb)?;
        let (event, deadline) = (text(claim, "event"), text(claim, "deadline"));
        rules.push(json!({
            "id": id,
            "ecosystem": "container",
            "purl": format!("pkg:docker/library/{name}"),
            "vers": vers,
            "event": event,
            "deadline": deadline,
            "title": format!("{name} official image release line {line} has ended"),
            "summary": format!("The vendor marks the product release used by these tags as {event} on {deadline}. Docker Official Images declares the affected tags at the recorded commit."),
            "severity": "high",
            "confidence": "likely",
            "confidenceNote": "The vendor dates the release line and Docker maps the versioned tags. Historical declarations do not establish registry retention.",
            "sources": [
                source,
                { "title": format!("Docker Official Images library/{name}"), "url": official_image_url(name, commit) },
            ],
            "x-container-tags": {
                "commit": commit,
                "productRule": claim["id"],
                "observedTags": distinct,
            },
        }));
    }
    if rules.is_empty() {
        notes.push(
            "No new dated release line matched the versioned tags in this official-images snapshot."
                .to_owned(),
        );
    }
    Ok((rules, notes))
}

/// Rehearses versioned aliases from immutable definitions without folding them into the inventory.
pub fn historical_tag_evidence(
    history: &[Value],
    mappings: &Value,
    rules: &[Value],
) -> Result<(Vec<Value>, Vec<String>, Vec<Value>)> {
    let mut drafts = Vec::new();
    let mut all_notes = Vec::new();
    let mut observations = Vec::new();
    for entry in history {
        let snapshot = &entry["snapshot"];
        let (line, committed_at) = (text(entry, "line"), text(entry, "committedAt"));
        let archive = &entry["vendorArchive"];
        let file = list(snapshot, "files").first();
        let archive_url = text(archive, "archiveUrl");
        let original = replay_timestamp(archive_url)
            .and_then(|stamp| archive_url.split(&format!("/web/{stamp}/")).nth(1));
        let valid = file.is_some_and(|file| {
            let tags = list(file, "tags");
            list(snapshot, "files").len() == 1
                && js::test(re!(r"^\d+(?:\.\d+)?$"), line)
                && is_commit(text(snapshot, "commit"))
                && is_commit(text(file, "blob"))
                && is_iso(committed_at)
                && !tags.is_empty()
                && tags.iter().all(|tag| {
                    let tag = text(tag, "tag");
                    tag == line
                        || tag.starts_with(&format!("{line}."))
                        || tag.starts_with(&format!("{line}-"))
                })
        }) && has_archive_reference(&archive["archiveUrl"], &archive["archivedAt"])
            && matches!(
                (url(text(archive, "url")), original.and_then(url)),
                (Some(input), Some(original)) if matches_capture_source(&input, &original)
            );
        let name = file.map_or("unknown", |f| text(f, "name"));
        if !valid {
            return Err(Error(format!(
                "Invalid historical official image evidence for {name}:{line}."
            )));
        }
        let ended = ended_image_lines(snapshot, mappings, rules)?;
        let found = match ended.as_slice() {
            [found] if found["line"] == line && found["source"]["url"] == archive["url"] => found,
            _ => {
                return Err(Error(format!(
                    "The archived claim needs review for {name}:{line}."
                )));
            }
        };
        let (mut proposed, mut notes) = draft_ended_image_lines(snapshot, &ended, rules)?;
        for rule in &mut proposed {
            rule["sources"][0]["archiveUrl"] = archive["archiveUrl"].clone();
            rule["sources"][0]["archivedAt"] = archive["archivedAt"].clone();
            rule["sources"][1]["archiveUrl"] =
                json!(format!("{RAW}/{}/library/{name}", text(snapshot, "commit")));
            rule["sources"][1]["archivedAt"] = json!(committed_at);
        }
        if proposed.is_empty() {
            notes.pop();
        }
        observations.push(json!({
            "image": name,
            "line": line,
            "commit": snapshot["commit"],
            "declaredTags": file.map_or(0, |f| list(f, "tags").len()),
            "event": found["claim"]["event"],
            "deadline": found["claim"]["deadline"],
            "draft": proposed.first().map(|rule| rule["id"].clone()),
            "notes": notes,
        }));
        drafts.extend(proposed);
        all_notes.extend(notes);
    }
    Ok((drafts, all_notes, observations))
}

/// The selection, the mappings and every rule of the registries they name.
pub fn read_container_tag_inputs(root: &Path) -> Result<(Value, Value, Vec<Value>)> {
    let selection = read_json(&root.join(POLICY_PATH))?;
    let mappings = read_json(&root.join(MAPPINGS_PATH))?;
    let mut registries: IndexSet<&str> = IndexSet::from(["container"]);
    registries.extend(
        mappings
            .as_object()
            .into_iter()
            .flatten()
            .map(|(_, mapping)| text(mapping, "registry")),
    );
    let mut rules = Vec::new();
    for registry in registries {
        let document = read_json(&root.join(format!("registry/{registry}.json")))?;
        rules.extend_from_slice(list(&document, "rules"));
    }
    check_mappings(&selection, &mappings, &rules)?;
    Ok((selection, mappings, rules))
}

/// Tracks tag assignments and linked claims even when they produce no eligible drafts.
pub fn container_tag_review_state(
    snapshot: &Value,
    mappings: &Value,
    rules: &[Value],
) -> Result<String> {
    let ids: IndexSet<&str> = mappings
        .as_object()
        .into_iter()
        .flatten()
        .flat_map(|(_, mapping)| list(mapping, "ruleIds"))
        .filter_map(Value::as_str)
        .collect();
    let images: Vec<Value> = list(snapshot, "files")
        .iter()
        .map(|file| json!({ "name": file["name"], "tags": file["tags"] }))
        .collect();
    let mut linked: Vec<(&str, String)> = rules
        .iter()
        .filter(|rule| ids.contains(text(rule, "id")))
        .map(|rule| (text(rule, "id"), fingerprint(rule)))
        .collect();
    linked.sort_by(|a, b| locale_compare(a.0, b.0));
    let state = json!({
        "images": images,
        "inventoryChanges": snapshot["notes"],
        "linkedRules": linked,
    });
    Ok(format!(
        "Container tag review state: {}",
        sha256(serde_json::to_string(&state)?.as_bytes())
    ))
}

fn archive_live_drafts(
    context: &dyn Context,
    drafts: &mut [Value],
    notes: &mut Vec<String>,
    product_rules: &[Value],
    commit_day: &str,
) -> Result<()> {
    if !is_iso(commit_day) {
        return Err(Error::new(
            "Expected a valid Docker Official Images commit date.",
        ));
    }
    let mut requested = IndexSet::new();
    for draft in drafts {
        let docker =
            text(&draft["sources"][1], "url").replacen(&format!("{REPOSITORY}/blob"), RAW, 1);
        draft["sources"][1]["archiveUrl"] = json!(docker);
        draft["sources"][1]["archivedAt"] = json!(commit_day);
        let link = text(&draft["sources"][0], "url").to_owned();
        let archived = product_rules
            .iter()
            .flat_map(|rule| list(rule, "sources"))
            .find(|s| {
                s["url"] == link && has_archive_reference(&s["archiveUrl"], &s["archivedAt"])
            });
        if let Some(archived) = archived {
            draft["sources"][0]["archiveUrl"] = archived["archiveUrl"].clone();
            draft["sources"][0]["archivedAt"] = archived["archivedAt"].clone();
        } else if requested.insert(link.clone()) {
            let href = url(&link).map(|u| u.href()).unwrap_or_default();
            let page = href.split('#').next().unwrap_or_default();
            let asked = context.fetch_text(
                &format!("https://web.archive.org/save/{page}"),
                &FetchOptions::default(),
            );
            notes.push(if asked.is_ok() {
                format!("Requested an archive for {link}; a verified replay is still needed.")
            } else {
                format!(
                    "Could not request an archive for {link}; a verified replay is still needed."
                )
            });
        }
    }
    Ok(())
}

pub struct ContainerTags {
    root: PathBuf,
}

impl ContainerTags {
    pub fn new(root: &Path) -> Self {
        Self {
            root: root.to_owned(),
        }
    }
}

impl Importer for ContainerTags {
    fn id(&self) -> &str {
        "container-tags"
    }
    fn ecosystem(&self) -> &str {
        "container"
    }
    fn description(&self) -> &str {
        "Dated vendor release lines with version-bearing tags in Docker Official Images"
    }
    fn import(&self, context: &dyn Context) -> Result<Output> {
        let (selection, mappings, rules) = read_container_tag_inputs(&self.root)?;
        let options = FetchOptions {
            redirect: Some(Redirect::SameOrigin),
            ..FetchOptions::default()
        };
        let head = fetch_json(context, &format!("{API}/commits/master"), &options)?;
        let snapshot = collect_image_tags(context, &selection, text(&head, "sha"))?;
        let ended = ended_image_lines(&snapshot, &mappings, &rules)?;
        let (mut drafts, mut notes) = draft_ended_image_lines(&snapshot, &ended, &rules)?;
        let vendors: IndexSet<String> = drafts
            .iter()
            .map(|rule| text(&rule["sources"][0], "url").to_owned())
            .collect();
        for vendor in vendors {
            context.fetch_text(&vendor, &FetchOptions::default())?;
        }
        let date = text(&head["commit"]["committer"], "date");
        archive_live_drafts(
            context,
            &mut drafts,
            &mut notes,
            &rules,
            js::prefix(date, 10),
        )?;
        notes.splice(
            0..0,
            [
                container_tag_review_state(&snapshot, &mappings, &rules)?,
                format!(
                    "Current tag declarations: {REPOSITORY}/tree/{}/library",
                    text(&snapshot, "commit")
                ),
            ],
        );
        Ok(drafted(drafts, notes))
    }
}

/// `container-tags-capture <outfile>`
pub fn capture_main(arguments: &[String]) -> Result<()> {
    let out = arguments
        .first()
        .ok_or_else(|| Error::new("Usage: container-tags-capture <outfile>"))?;
    let (selection, _, _) = read_container_tag_inputs(Path::new("."))?;
    let transport = Transport::new(Network);
    let context = LiveContext::new(&transport, noon(text(&selection, "observedAt"))?, None);
    let snapshot = collect_image_tags(&context, &selection, text(&selection, "commit"))?;
    output::write_file(Path::new(out), output::json_text(&snapshot)?)
}

const BASE_IMAGES: [&str; 4] = ["almalinux", "fedora", "oraclelinux", "rockylinux"];

#[derive(Clone)]
struct BaseOs {
    family: String,
    version: String,
    codename: Option<String>,
}

impl BaseOs {
    fn json(&self) -> Value {
        json!({
            "family": self.family,
            "version": self.version,
            "codename": self.codename,
            "purl": format!("pkg:generic/{}", self.family),
        })
    }

    fn new(family: &str, version: &str, codename: Option<&str>) -> Self {
        Self {
            family: family.to_owned(),
            version: version.to_owned(),
            codename: codename.map(str::to_owned),
        }
    }
}

fn first_group(pattern: &fancy_regex::Regex, text: &str) -> Option<String> {
    js::first(pattern, text).map(|found| js::group(&found, 1).to_owned())
}

fn base_distribution(
    name: &str,
    directory: &str,
    git_fetch: &str,
    tags: &[String],
) -> Option<BaseOs> {
    let reference = first_group(re!(r"^refs\/heads\/(\d+)$"), git_fetch);
    let (family, version) = match name {
        "rockylinux" => (
            "rocky-linux",
            first_group(
                re!(r"^refs\/heads\/Rocky-(\d+\.\d+)\.\d{8}-(?:Base|Minimal)-[a-z0-9_]+$"),
                git_fetch,
            ),
        ),
        "oraclelinux" => (
            "oracle-linux",
            first_group(re!(r"^(\d+)(?:-slim(?:-fips)?)?\/?$"), directory),
        ),
        "almalinux" => (
            "almalinux",
            tags.iter()
                .filter_map(|tag| first_group(re!(r"^(\d+\.\d+)(?:-minimal)?$"), tag))
                .find(|version| version.split('.').next() == reference.as_deref()),
        ),
        "fedora" => (
            "fedora",
            reference.filter(|_| !tags.iter().any(|tag| tag == "rawhide")),
        ),
        _ => return None,
    };
    version
        .filter(|v| !v.is_empty())
        .map(|version| BaseOs::new(family, &version, None))
}

fn os_for_directory(
    name: &str,
    directory: &str,
    git_fetch: &str,
    codenames: &[Value],
    tags: &[String],
) -> Option<BaseOs> {
    if BASE_IMAGES.contains(&name) {
        return base_distribution(name, directory, git_fetch, tags);
    }
    let parts: Vec<&str> = directory
        .strip_suffix('/')
        .unwrap_or(directory)
        .split('/')
        .collect();
    if parts
        .iter()
        .any(|p| p.is_empty() || *p == "." || *p == ".." || p.contains('\\'))
    {
        return None;
    }
    let leaf = parts.last().copied().unwrap_or_default();
    let variant = match name {
        "drupal" => leaf
            .strip_prefix("apache-")
            .or_else(|| leaf.strip_prefix("fpm-"))
            .unwrap_or(leaf)
            .to_owned(),
        "mariadb" => {
            first_group(re!(r"^\d+\.\d+-([a-z]+)$"), leaf).unwrap_or_else(|| leaf.to_owned())
        }
        _ => leaf.to_owned(),
    };
    let alpine = first_group(re!(r"^alpine([1-9]\d*\.\d+)$"), &variant).or_else(|| {
        (name == "alpine")
            .then(|| first_group(re!(r"^refs\/heads\/v([1-9]\d*\.\d+)$"), git_fetch))
            .flatten()
    });
    if let Some(version) = alpine {
        return Some(BaseOs::new("alpine", &version, None));
    }
    // Base-distribution images identify the release in their artifact directory or ref.
    let codename = if name == "ubuntu" && leaf == "oci" {
        first_group(
            re!(r"^refs\/tags\/dist-([a-z][a-z0-9]+)-[a-z0-9]+-\d+(?:\.\d+)?-[a-f0-9]+$"),
            git_fetch,
        )
    } else if name == "debian" && leaf == "oci" {
        parts.iter().rev().nth(1).map(|p| (*p).to_owned())
    } else {
        Some(js::replace_all(re!(r"^slim-|-slim$"), &variant, |_| {
            String::new()
        }))
    }
    .filter(|c| !c.is_empty())?;
    let matches: Vec<&Value> = codenames
        .iter()
        .filter(|row| row["family"] != "nodejs-lts" && row["codename"] == codename.as_str())
        .collect();
    let [row] = matches.as_slice() else {
        return None;
    };
    let (family, version) = (text(row, "family"), text(row, "version"));
    // The image-variants v1 format accepts only integer Debian release lines.
    if family == "debian" && version.contains('.') {
        return None;
    }
    Some(BaseOs::new(family, version, Some(&codename)))
}

fn common_os(claims: &[Option<BaseOs>]) -> Option<BaseOs> {
    let first = claims.first()?.as_ref()?;
    claims
        .iter()
        .all(|os| {
            os.as_ref()
                .is_some_and(|os| os.family == first.family && os.version == first.version)
        })
        .then(|| first.clone())
}

struct Claim {
    base_os: Option<BaseOs>,
    architectures: Vec<String>,
    shared_tags: Vec<String>,
}

fn rows_from_library(
    source: &str,
    name: &str,
    commit: &str,
    codenames: &[Value],
) -> Result<Vec<Value>> {
    let path = format!("library/{name}");
    let blocks = parse_fields(source)?;
    let (defaults, entries) = match blocks.split_first() {
        Some((defaults, entries))
            if defaults.contains_key("maintainers") && !entries.is_empty() =>
        {
            (defaults, entries)
        }
        _ => {
            return Err(Error(format!("Missing Docker library metadata in {path}.")));
        }
    };
    let tag_name = re!(r"^[A-Za-z0-9_][A-Za-z0-9_.-]{0,127}$");
    let architecture = re!(r"^[a-z0-9]+(-[a-z0-9]+)*$");
    let mut claims_by_tag: IndexMap<String, Vec<Claim>> = IndexMap::new();
    for entry in entries {
        let value = |key: &str| {
            entry
                .get(key)
                .or_else(|| defaults.get(key))
                .map(String::as_str)
        };
        let tags = field_list(value("tags"), tag_name)?;
        let shared_tags = field_list(value("sharedtags"), tag_name)?;
        let architectures = field_list(
            Some(value("architectures").unwrap_or("amd64")),
            architecture,
        )?;
        if tags.is_empty() {
            return Err(Error(format!("Missing Tags in {path}.")));
        }
        let by_architecture: Vec<Option<BaseOs>> = architectures
            .iter()
            .map(|arch| {
                if arch.starts_with("windows-") {
                    return None;
                }
                let at = |key: &str| {
                    value(&format!("{arch}-{key}"))
                        .or_else(|| value(key))
                        .unwrap_or_default()
                };
                os_for_directory(name, at("directory"), at("gitfetch"), codenames, &tags)
            })
            .collect();
        let base_os = common_os(&by_architecture);
        let all: IndexSet<&String> = tags.iter().chain(&shared_tags).collect();
        for tag in all {
            claims_by_tag.entry(tag.clone()).or_default().push(Claim {
                base_os: base_os.clone(),
                architectures: architectures.clone(),
                shared_tags: shared_tags.clone(),
            });
        }
    }
    claims_by_tag.sort_by(|a, _, b, _| js::cmp(a, b));
    let sorted = |values: Vec<String>| {
        let mut values = values;
        values.sort_by(|a, b| js::cmp(a, b));
        values.dedup();
        values
    };
    let mut rows = Vec::new();
    for (tag, claims) in claims_by_tag {
        let all: Vec<Option<BaseOs>> = claims.iter().map(|c| c.base_os.clone()).collect();
        let Some(base_os) = common_os(&all) else {
            continue;
        };
        let shared = sorted(claims.iter().flat_map(|c| c.shared_tags.clone()).collect());
        let shared: Vec<&String> = shared.iter().filter(|alias| **alias != tag).collect();
        let architectures = sorted(
            claims
                .iter()
                .flat_map(|c| c.architectures.clone())
                .collect(),
        );
        rows.push(json!({
            "imagePurl": format!("pkg:docker/library/{name}"),
            "tag": tag,
            "sharedTags": shared,
            "architectures": architectures,
            "baseOs": base_os.json(),
            "source": { "repository": REPOSITORY, "commit": commit, "path": path },
        }));
    }
    Ok(rows)
}

/// Reads one Docker library definition at a full, immutable official-images commit.
pub fn import_image_variants(
    context: &dyn Context,
    name: &str,
    commit: &str,
    codenames: &[Value],
) -> Result<Value> {
    if !js::test(re!(r"^[a-z0-9]+([._-][a-z0-9]+)*$"), name) || !is_commit(commit) {
        return Err(Error::new(
            "Expected an official image name and full Git SHA.",
        ));
    }
    let body = context.fetch_text(
        &format!("{RAW}/{commit}/library/{name}"),
        &FetchOptions::default(),
    )?;
    let rows = rows_from_library(&body, name, commit, codenames)?;
    Ok(json!({ "schemaVersion": "ebb.image-variants.v1", "rows": rows }))
}

pub fn read_image_variants(table_directory: &Path) -> Result<Option<Value>> {
    let path = table_directory.join("image-variants.json");
    if !path.exists() {
        return Ok(None);
    }
    read_json(&path).map(Some)
}

pub struct ImageVariants {
    root: PathBuf,
}

impl ImageVariants {
    pub fn new(root: &Path) -> Self {
        Self {
            root: root.to_owned(),
        }
    }
}

impl Importer for ImageVariants {
    fn id(&self) -> &str {
        "image-variants"
    }
    fn ecosystem(&self) -> &str {
        "image-variants"
    }
    fn description(&self) -> &str {
        "Base distributions declared in Docker Official Images library files"
    }
    fn import(&self, context: &dyn Context) -> Result<Output> {
        let registry = self.root.join("registry");
        let container = read_json(&registry.join("container.json"))?;
        let codenames = read_json(&registry.join("tables/codenames.json"))?;
        let previous = read_image_variants(&registry.join("tables"))?.unwrap_or(Value::Null);
        let head = fetch_json(
            context,
            &format!("{API}/commits/master"),
            &FetchOptions::default(),
        )?;
        let commit = text(&head, "sha");
        if !is_commit(commit) {
            return Err(Error::new(
                "Official Images HEAD did not contain a full Git SHA.",
            ));
        }
        let mut names: Vec<String> = BASE_IMAGES.iter().map(|n| (*n).to_owned()).collect();
        names.extend(list(&container, "rules").iter().filter_map(|rule| {
            first_group(
                re!(r"^pkg:docker\/library\/([a-z0-9._-]+)$"),
                text(rule, "purl"),
            )
        }));
        names.sort_by(|a, b| js::cmp(a, b));
        names.dedup();

        let verified: IndexMap<String, &Value> = list(&previous, "rows")
            .iter()
            .filter(|row| !row["digests"].is_null())
            .map(|row| {
                let key = format!("{}@{}", text(row, "imagePurl"), text(row, "tag"));
                (key, row)
            })
            .collect();
        let mut files = Map::new();
        let mut rows = Vec::new();
        let mut notes = Vec::new();
        for name in names {
            let path = format!("library/{name}");
            let url = format!("{RAW}/{commit}/{path}");
            let body = match context.fetch_text(&url, &FetchOptions::default()) {
                Ok(body) => body,
                Err(error) if error.0.ends_with("HTTP 404") => {
                    files.insert(path, Value::Null);
                    notes.push(format!("{name}: no upstream library file."));
                    continue;
                }
                Err(error) => return Err(error),
            };
            let found = rows_from_library(&body, &name, commit, list(&codenames, "rows"))?;
            if found.is_empty() {
                notes.push(format!(
                    "{name}: no unambiguous supported distribution in library metadata."
                ));
            }
            files.insert(path, json!(sha256(body.as_bytes())));
            for mut row in found {
                let key = format!("{}@{}", text(&row, "imagePurl"), text(&row, "tag"));
                if let Some(old) = verified.get(&key)
                    && old["baseOs"]["purl"] == row["baseOs"]["purl"]
                    && old["baseOs"]["version"] == row["baseOs"]["version"]
                    && old["architectures"] == row["architectures"]
                {
                    put(&mut row, "digests", Some(old["digests"].clone()));
                }
                rows.push(row);
            }
        }
        rows.extend(
            list(&previous, "rows")
                .iter()
                .filter(|row| !row["source"]["url"].is_null())
                .cloned(),
        );
        Ok(Output::Table {
            table: json!({
                "schemaVersion": "ebb.image-variants.v1",
                "snapshot": {
                    "commit": commit,
                    "accessedAt": iso_date(context.now()),
                    "files": files,
                },
                "rows": rows,
            }),
            notes,
        })
    }
}
