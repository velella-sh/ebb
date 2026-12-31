//! `github-actions.ts`, `github-actions-candidates.ts`, `actions-archived.ts`, `selection/actions-top.ts`,
//! `repository-archived.ts`, `runner-images.ts` and `ci-images-1.ts`.

use super::super::registry_text::{no_deadline, no_successor};
use super::super::{Context, FetchOptions, Importer, Output, Redirect, fetch_json, iso_date};
use super::{drafted, encode_component, is_iso, list, put, read_json, text, yaml};
use crate::http::{LiveContext, Network, Transport};
use crate::js::{self, re};
use crate::recording::sha256;
use crate::{Error, Result, output};
use chrono::Utc;
use indexmap::{IndexMap, IndexSet};
use serde_json::{Value, json};
use std::path::{Path, PathBuf};
use velella_ebb::purl::{PackageUrl, format_purl, parse_purl};
use velella_ebb::vers::version_scheme;

const GITHUB_API: &str = "https://api.github.com";
const GITHUB_JSON: &str = "application/vnd.github+json";
pub const ACTION_SELECTION_PATH: &str = "tools/importers/selection/actions-top.json";
const ARCHIVE_EVENT: &str = "end-of-life";
const MANIFESTS: [&str; 2] = ["action.yml", "action.yaml"];

fn github_json() -> FetchOptions {
    FetchOptions {
        accept: Some(GITHUB_JSON.to_owned()),
        redirect: Some(Redirect::SameOrigin),
        ..FetchOptions::default()
    }
}

fn not_found(error: &Error) -> bool {
    error.0.ends_with("HTTP 404")
}

fn repository_name(value: &str) -> Result<String> {
    let name = value.to_lowercase();
    if !js::test(re!(r"^[a-z0-9][a-z0-9-]*\/[a-z0-9_.-]+$"), &name) {
        return Err(Error(format!("Invalid Action repository: {value}")));
    }
    Ok(name)
}

/// `{isArchived, defaultBranchRef, yml, yaml}` of each repository GitHub knows.
type Repositories = IndexMap<String, Value>;

pub fn inspect_actions(
    context: &dyn Context,
    names: &[String],
    fallback: Option<&str>,
) -> Result<Repositories> {
    let mut repositories = Repositories::new();
    // Batch root-file lookups to stay below GitHub's REST budget.
    for batch in names.chunks(25) {
        let mut fields = Vec::new();
        for (index, value) in batch.iter().enumerate() {
            let name = repository_name(value)?;
            let mut parts = name.split('/');
            let owner = serde_json::to_string(parts.next().unwrap_or_default())?;
            let repository = serde_json::to_string(parts.next().unwrap_or_default())?;
            fields.push(format!(
                "r{index}: repository(owner: {owner}, name: {repository}) {{\n        isArchived defaultBranchRef {{ name }}\n        yml: object(expression: \"HEAD:{}\") {{ __typename }}\n        yaml: object(expression: \"HEAD:{}\") {{ __typename }}\n      }}",
                MANIFESTS[0], MANIFESTS[1]
            ));
        }
        let query = format!("query {{ {} }}", fields.join("\n"));
        let options = FetchOptions {
            body: Some(serde_json::to_string(&json!({ "query": query }))?),
            ..github_json()
        };
        let result = fetch_json(context, &format!("{GITHUB_API}/graphql"), &options)?;
        let errors = list(&result, "errors");
        if result["data"].is_null() || errors.iter().any(|error| error["type"] != "NOT_FOUND") {
            if let Some(fallback) = fallback {
                return inspect_actions_rest(context, names, fallback == "archived");
            }
            let types: Vec<&str> = errors
                .iter()
                .map(|error| error["type"].as_str().unwrap_or("unknown"))
                .collect();
            let types = if types.is_empty() {
                "no data".to_owned()
            } else {
                types.join(", ")
            };
            return Err(Error(format!(
                "GitHub repository lookup failed; selection is incomplete ({types})."
            )));
        }
        for (index, name) in batch.iter().enumerate() {
            let repository = &result["data"][format!("r{index}")];
            if repository["defaultBranchRef"].is_object() {
                repositories.insert(name.clone(), repository.clone());
            }
        }
    }
    Ok(repositories)
}

/// The workflow token may read public metadata over REST without GraphQL access to branch objects.
fn inspect_actions_rest(
    context: &dyn Context,
    names: &[String],
    archived_only: bool,
) -> Result<Repositories> {
    let get = |url: &str| match fetch_json(context, url, &github_json()) {
        Ok(value) => Ok(Some(value)),
        Err(error) if not_found(&error) => Ok(None),
        Err(error) => Err(error),
    };
    let mut repositories = Repositories::new();
    for value in names {
        let name = repository_name(value)?;
        let url = format!("{GITHUB_API}/repos/{name}");
        let Some(detail) = get(&url)? else { continue };
        let (Some(full_name), Some(archived), Some(branch)) = (
            detail["full_name"].as_str(),
            detail["archived"].as_bool(),
            detail["default_branch"].as_str(),
        ) else {
            return Err(Error(format!(
                "GitHub returned unexpected repository metadata for {name}."
            )));
        };
        // A renamed repository is gone under its old name. An archived one still stops the run.
        if full_name.to_lowercase() != name {
            if archived_only && archived {
                return Err(Error(format!(
                    "GitHub returned a different repository for {name}; refresh the selection."
                )));
            }
            continue;
        }
        let mut repository = json!({
            "isArchived": archived, "defaultBranchRef": { "name": branch }, "yml": null, "yaml": null,
        });
        // Only archived candidates need root manifests for the weekly importer.
        if !archived_only || archived {
            for (index, path) in MANIFESTS.iter().enumerate() {
                let manifest = get(&format!(
                    "{url}/contents/{path}?ref={}",
                    encode_component(branch)
                ))?;
                if manifest.is_none_or(|manifest| manifest["type"] != "file") {
                    continue;
                }
                let key = if index == 0 { "yml" } else { "yaml" };
                repository[key] = json!({ "__typename": "Blob" });
                break;
            }
        }
        repositories.insert(name, repository);
    }
    Ok(repositories)
}

fn has_manifest(repository: &Value) -> bool {
    repository["yml"]["__typename"] == "Blob" || repository["yaml"]["__typename"] == "Blob"
}

fn search(context: &dyn Context, query: &str, page: u64) -> Result<Value> {
    fetch_json(
        context,
        &format!(
            "{GITHUB_API}/search/repositories?q={query}&sort=stars&order=asc&per_page=100&page={page}"
        ),
        &github_json(),
    )
}

/// Every repository of one topic with its archive flag. Search returns only the first 1,000
/// matches, so oversized star ranges are split.
fn collect(
    context: &dyn Context,
    topic: &str,
    min: u64,
    max: Option<u64>,
    matches: &mut IndexMap<String, bool>,
) -> Result<()> {
    let range = max.map_or_else(|| format!(">={min}"), |max| format!("{min}..{max}"));
    let query = encode_component(&format!("topic:{topic} stars:{range}"));
    let first = search(context, &query, 1)?;
    if first["incomplete_results"] == true {
        return Err(Error(format!(
            "GitHub returned an incomplete search for {topic}."
        )));
    }
    let total = first["total_count"].as_u64().unwrap_or(0);
    if total > 1000 {
        let middle = max.map_or(min * 2, |max| (min + max) / 2);
        if max == Some(min) {
            return Err(Error(format!(
                "More than 1,000 {topic} repositories have {min} stars."
            )));
        }
        collect(context, topic, min, Some(middle), matches)?;
        return collect(context, topic, middle + 1, max, matches);
    }
    let mut found = IndexSet::new();
    for number in 1..=total.div_ceil(100).max(1) {
        let current = if number == 1 {
            first.clone()
        } else {
            search(context, &query, number)?
        };
        if current["incomplete_results"] == true || current["total_count"] != first["total_count"] {
            return Err(Error(format!(
                "GitHub results changed while paging {topic}; retry selection."
            )));
        }
        for item in list(&current, "items") {
            let name = repository_name(text(item, "full_name"))?;
            found.insert(name.clone());
            matches.insert(name, item["archived"] == true);
        }
    }
    if found.len() as u64 != total {
        return Err(Error(format!(
            "GitHub pagination did not yield every {topic} repository."
        )));
    }
    Ok(())
}

pub fn build_action_selection(context: &dyn Context, tracked: &[String]) -> Result<Value> {
    let carried: IndexSet<String> = tracked
        .iter()
        .map(|name| repository_name(name))
        .collect::<Result<_>>()?;
    let mut names = carried.clone();
    let mut measured = Vec::new();
    for topic in ["github-actions", "github-action", "actions"] {
        let mut matches = IndexMap::new();
        collect(context, topic, 100, None, &mut matches)?;
        let archived = matches.values().filter(|archived| **archived).count();
        measured
            .push(json!({ "topic": topic, "repositories": matches.len(), "archived": archived }));
        names.extend(matches.into_keys());
    }
    let mut sorted: Vec<String> = names.into_iter().collect();
    sorted.sort_by(|a, b| js::cmp(a, b));
    let repositories = inspect_actions(context, &sorted, None)?;
    let manifest = |name: &String| repositories.get(name).is_some_and(has_manifest);
    let selected: Vec<&String> = sorted
        .iter()
        .filter(|name| carried.contains(*name) || manifest(name))
        .collect();
    let archived: Vec<&&String> = selected
        .iter()
        .filter(|name| {
            repositories
                .get(**name)
                .is_some_and(|r| r["isArchived"] == true && has_manifest(r))
        })
        .collect();
    let missing: Vec<&String> = sorted.iter().filter(|name| !manifest(name)).collect();
    Ok(json!({
        "schemaVersion": "ebb.actions-top.v1",
        "selectedAt": iso_date(context.now()),
        "archiveEvent": ARCHIVE_EVENT,
        "topics": measured,
        "repositories": selected,
        "archived": archived,
        "missingManifest": missing,
    }))
}

fn live(token: Option<String>, run: impl FnOnce(&dyn Context) -> Result<()>) -> Result<()> {
    let transport = Transport::new(Network);
    run(&LiveContext::new(&transport, Utc::now(), token))
}

fn token() -> Option<String> {
    std::env::var("GH_TOKEN")
        .or_else(|_| std::env::var("GITHUB_TOKEN"))
        .ok()
        .filter(|token| !token.is_empty())
}

/// `actions-top [output]`: refreshes the frozen selection.
pub fn actions_top_main(arguments: &[String]) -> Result<()> {
    let token = token().ok_or_else(|| {
        Error::new("GitHub authentication is needed to refresh the Action selection.")
    })?;
    let registry = read_json(Path::new("registry/github-actions.json"))?;
    let expected = read_json(Path::new(
        "tools/coverage/expected/github-actions-inventory.json",
    ))?;
    let mut tracked: Vec<String> = list(&registry, "rules")
        .iter()
        .filter_map(|rule| js::first(re!(r"^pkg:github\/([^/]+\/[^/]+)$"), text(rule, "purl")))
        .map(|found| js::group(&found, 1).to_owned())
        .collect();
    tracked.extend(
        expected["actions"]
            .as_object()
            .into_iter()
            .flatten()
            .map(|(name, _)| name.split('/').take(2).collect::<Vec<_>>().join("/")),
    );
    let out = arguments
        .first()
        .map_or(ACTION_SELECTION_PATH, String::as_str);
    live(Some(token), |context| {
        let selection = build_action_selection(context, &tracked)?;
        output::write_file(Path::new(out), output::json_text(&selection)?)
    })
}

fn archived_action_id(name: &str) -> String {
    let component = name.replace('/', ".");
    let suffix = if component.contains('_') {
        format!(
            "{}.{}",
            component.replace('_', "-"),
            &sha256(name.as_bytes())[..12]
        )
    } else {
        component
    };
    format!("github-actions.archived.{suffix}")
}

/// The one repository a README's opening names as its replacement.
pub fn declared_successor(readme: &str) -> Option<String> {
    let readme = readme.replace("\r\n", "\n").replace('\r', "\n");
    let heading = js::first(re!(r"(?m)^#{2,6}\s"), &readme).and_then(|found| found.get(0));
    let opening = heading.map_or(&readme[..], |heading| &readme[..heading.start()]);
    let opening = opening.split('\n').take(30).collect::<Vec<_>>().join("\n");
    let mut notices = js::matches(
        re!(
            r"(?m)^.*\b(?:successor|replacement|replaced by|migrat(?:e|ing) to|use .+ instead|recommend(?:ed|ing)?)\b.*$",
            "i"
        ),
        &opening,
    );
    notices.extend(js::matches(
        re!(
            r"(?m)^\*{0,2}Maintained Actions:\*{0,2}\s*\n(?:[ \t]*[-*].+\n?)+",
            "i"
        ),
        &opening,
    ));
    let mut names = IndexSet::new();
    for notice in notices {
        let notice = js::group(&notice, 0);
        for pattern in [
            re!(
                r"https:\/\/github\.com\/([a-z0-9-]+\/[a-z0-9_.-]+)(?=[\s)>\]])",
                "i"
            ),
            re!(r"`([a-z0-9-]+\/[a-z0-9_.-]+)`", "i"),
        ] {
            names.extend(
                js::matches(pattern, notice)
                    .iter()
                    .map(|found| js::group(found, 1).to_lowercase()),
            );
        }
    }
    (names.len() == 1).then(|| names.pop()).flatten()
}

fn owner_readme(context: &dyn Context, name: &str, branch: &str) -> Result<String> {
    let url = format!(
        "{GITHUB_API}/repos/{name}/readme?ref={}",
        encode_component(branch)
    );
    let options = FetchOptions {
        accept: Some("application/vnd.github.raw+json".to_owned()),
        ..github_json()
    };
    match context.fetch_text(&url, &options) {
        Err(error) if not_found(&error) => Ok(String::new()),
        other => other,
    }
}

enum Names {
    Selected(PathBuf),
    Given(Vec<String>),
}

pub struct ArchivedActions(Names);

impl ArchivedActions {
    pub fn selected(root: &Path) -> Self {
        Self(Names::Selected(root.join(ACTION_SELECTION_PATH)))
    }

    pub fn of(names: &[&str]) -> Self {
        Self(Names::Given(
            names.iter().map(|n| (*n).to_owned()).collect(),
        ))
    }

    fn selection(&self) -> Result<Vec<String>> {
        let path = match &self.0 {
            Names::Given(names) => return Ok(names.clone()),
            Names::Selected(path) => path,
        };
        let snapshot = read_json(path)?;
        let names: Option<Vec<String>> = snapshot["repositories"].as_array().and_then(|names| {
            names
                .iter()
                .map(|name| repository_name_exact(name.as_str()?))
                .collect()
        });
        match names {
            Some(names) if snapshot["schemaVersion"] == "ebb.actions-top.v1" => Ok(names),
            _ => Err(Error::new("Invalid archived Action selection.")),
        }
    }
}

/// A selected name must already be in its canonical form.
fn repository_name_exact(name: &str) -> Option<String> {
    repository_name(name)
        .ok()
        .filter(|canonical| canonical == name)
}

impl Importer for ArchivedActions {
    fn id(&self) -> &str {
        "actions-archived"
    }
    fn ecosystem(&self) -> &str {
        "github-actions"
    }
    fn description(&self) -> &str {
        "Archived Action repositories with a root Action manifest"
    }
    fn import(&self, context: &dyn Context) -> Result<Output> {
        let mut selected = self.selection()?;
        selected.sort_by(|a, b| js::cmp(a, b));
        selected.dedup();
        let repositories = inspect_actions(context, &selected, Some("archived"))?;
        let mut rules = Vec::new();
        let mut notes = Vec::new();
        for (name, repository) in &repositories {
            if repository["isArchived"] != true {
                continue;
            }
            if !has_manifest(repository) {
                notes.push(format!(
                    "{name}: no root Action manifest on the default branch."
                ));
                continue;
            }
            let api_url = format!("{GITHUB_API}/repos/{name}");
            let metadata = fetch_json(context, &api_url, &github_json())?;
            if metadata["full_name"]
                .as_str()
                .map(str::to_lowercase)
                .as_ref()
                != Some(name)
            {
                return Err(Error(format!(
                    "GitHub returned a different repository for {name}; refresh the selection."
                )));
            }
            if metadata["archived"] != true {
                continue;
            }
            let branch = metadata["default_branch"].as_str();
            if branch.is_none() || branch != repository["defaultBranchRef"]["name"].as_str() {
                return Err(Error(format!(
                    "GitHub changed the default branch for {name} during the scan; retry the importer."
                )));
            }
            let candidate =
                declared_successor(&owner_readme(context, name, branch.unwrap_or_default())?);
            let active = match &candidate {
                Some(candidate) if candidate != name => {
                    inspect_actions(context, std::slice::from_ref(candidate), Some("all"))?
                        .shift_remove(candidate)
                }
                _ => None,
            };
            let successor = candidate.as_ref().filter(|_| {
                active
                    .as_ref()
                    .is_some_and(|a| a["isArchived"] != true && has_manifest(a))
            });
            if let Some(candidate) = &candidate
                && successor.is_none()
            {
                notes.push(format!(
                    "{name}: README replacement {candidate} is not a verified active Action."
                ));
            }
            let mut sources = vec![
                json!({ "title": format!("GitHub repository: {name}"), "url": format!("https://github.com/{name}") }),
                json!({ "title": format!("GitHub archived flag: {name}"), "url": api_url }),
            ];
            if successor.is_some() {
                sources.push(json!({ "title": "Owner README naming the successor", "url": format!("https://github.com/{name}#readme") }));
            }
            let mut rule = json!({
                "id": archived_action_id(name),
                "ecosystem": "github-actions",
                "purl": format!("pkg:github/{name}"),
                "vers": "vers:semver/*",
                "event": ARCHIVE_EVENT,
                "title": format!("{name} is archived"),
                "summary": format!("The owner archived the GitHub Action repository {name}. The archive flag does not give a retirement date."),
                "severity": "medium",
                "confidence": "likely",
                "confidenceNote": "GitHub's archive flag identifies the owner action but gives no effective retirement date.",
                "noDeadline": no_deadline(&api_url, context.now()),
                "sources": sources,
            });
            put(
                &mut rule,
                "replacements",
                successor.map(|successor| {
                    json!([{
                        "purl": format!("pkg:github/{successor}"),
                        "name": successor,
                        "kind": "successor",
                        "note": "The archived Action maintainer names this Action in its README.",
                    }])
                }),
            );
            if let Some(description) = metadata["description"].as_str()
                && !js::trim(description).is_empty()
            {
                rule["x-github-actions"] = json!({ "repositoryDescription": description });
            }
            rules.push(rule);
        }
        if !rules.is_empty() {
            notes.push("Verify archive captures and record the passing evidence checks before accepting the drafts.".to_owned());
        }
        Ok(drafted(rules, notes))
    }
}

/// Node.js runtimes GitHub has removed from the Actions runner: name, date, post title and URL.
const RETIRED_RUNTIMES: [(&str, &str, &str, &str); 3] = [
    (
        "node12",
        "2023-08-14",
        "Removal of Node12 from the Actions runner",
        "https://github.blog/changelog/2023-07-16-github-actions-removal-of-node12-from-the-actions-runner/",
    ),
    (
        "node16",
        "2024-11-12",
        "End of life for Actions Node16",
        "https://github.blog/changelog/2024-09-25-end-of-life-for-actions-node16/",
    ),
    (
        "node20",
        "2026-09-23",
        "Node 20 is no longer available in GitHub Actions",
        "https://github.blog/changelog/2026-09-23-node-20-is-no-longer-available-in-github-actions/",
    ),
];

/// JavaScript actions whose old majors workflows commonly pin. Sorted.
pub const ACTION_CANDIDATES: [&str; 11] = [
    "actions/cache",
    "actions/checkout",
    "actions/download-artifact",
    "actions/github-script",
    "actions/labeler",
    "actions/setup-go",
    "actions/setup-java",
    "actions/setup-node",
    "actions/setup-python",
    "actions/stale",
    "actions/upload-artifact",
];

/// Manifests read at once.
const BATCH: usize = 8;

#[derive(Clone)]
struct Tagged {
    tag: String,
    /// `runs.using` of the action's metadata at the tag.
    using: Option<String>,
    file: &'static str,
}

#[derive(Clone)]
struct Release {
    tagged: Tagged,
    version: String,
    major: u64,
}

fn read_manifest(context: &dyn Context, action: &str, tag: &str) -> Result<Option<Tagged>> {
    for file in MANIFESTS {
        let url = format!("https://raw.githubusercontent.com/{action}/{tag}/{file}");
        let body = match context.fetch_text(&url, &FetchOptions::default()) {
            Ok(body) => body,
            Err(error) if error.0.contains("HTTP 404") => continue,
            Err(error) => return Err(error),
        };
        let using = yaml(&body)
            .ok()
            .and_then(|doc| doc["runs"]["using"].as_str().map(str::to_lowercase));
        return Ok(Some(Tagged {
            tag: tag.to_owned(),
            using,
            file,
        }));
    }
    Ok(None)
}

/// The releases of an action and its version tags by major.
type Tags = (Vec<Release>, Vec<(u64, Tagged)>);

/// Every stable release and moving major tag of `action`, each with the manifest at that tag.
fn read_tags(context: &dyn Context, action: &str) -> Result<Tags> {
    let refs = context.fetch_text(
        &format!("https://github.com/{action}.git/info/refs?service=git-upload-pack"),
        &FetchOptions::default(),
    )?;
    let mut tags: Vec<String> = js::matches(
        re!(r"(?m)([0-9a-f]{40}) refs\/tags\/([^\s^]+)(\^\{\})?$"),
        &refs,
    )
    .iter()
    .map(|found| js::group(found, 2).to_owned())
    .collect::<IndexSet<_>>()
    .into_iter()
    .collect();
    tags.sort_by(|a, b| js::cmp(a, b));

    let mut versions: IndexMap<String, String> = IndexMap::new();
    for tag in &tags {
        let Some(found) = js::first(re!(r"^v?(\d+)\.(\d+)(?:\.(\d+))?$"), tag) else {
            continue;
        };
        let patch = found.get(3).map(|patch| patch.as_str());
        let version = format!(
            "{}.{}.{}",
            js::group(&found, 1),
            js::group(&found, 2),
            patch.unwrap_or("0")
        );
        // `v1.2.0` over `v1.2`: a range boundary is proven only by a full three-part tag.
        if !versions.contains_key(&version) || patch.is_some() {
            versions.insert(version, tag.clone());
        }
    }
    let moving: Vec<&String> = tags
        .iter()
        .filter(|tag| js::test(re!(r"^v(\d+)$"), tag))
        .collect();

    let wanted: Vec<&String> = versions.values().chain(moving.iter().copied()).collect();
    let mut manifests = IndexMap::new();
    for batch in wanted.chunks(BATCH) {
        for tag in batch {
            if let Some(manifest) = read_manifest(context, action, tag)? {
                manifests.insert((*tag).clone(), manifest);
            }
        }
    }

    let compare = version_scheme("semver")
        .map_err(|error| Error(error.message))?
        .compare;
    let mut releases: Vec<Release> = versions
        .iter()
        .map(|(version, tag)| Release {
            version: version.clone(),
            major: version
                .split('.')
                .next()
                .and_then(|m| m.parse().ok())
                .unwrap_or(0),
            tagged: manifests.get(tag).cloned().unwrap_or_else(|| Tagged {
                tag: tag.clone(),
                using: None,
                file: MANIFESTS[0],
            }),
        })
        .collect();
    releases.sort_by(|a, b| compare(&a.version, &b.version).unwrap_or(0).cmp(&0));
    let mut major_tags: Vec<(u64, Tagged)> = moving
        .iter()
        .filter_map(|tag| {
            let manifest = manifests.get(*tag)?.clone();
            Some((tag[1..].parse().ok()?, manifest))
        })
        .collect();
    major_tags.sort_by_key(|entry| entry.0);
    Ok((releases, major_tags))
}

struct Band {
    constraints: Vec<String>,
    boundaries: Vec<usize>,
    first: usize,
    last: usize,
    text: String,
    one: bool,
}

/// The consecutive releases that declare `using`, and the VERS constraints that select exactly them.
fn band(releases: &[Release], using: &str) -> Band {
    let inside = |index: usize| releases[index].tagged.using.as_deref() == Some(using);
    let mut constraints = Vec::new();
    let mut runs: Vec<(usize, usize)> = Vec::new();
    let mut boundaries = Vec::new();
    for (index, release) in releases.iter().enumerate() {
        let here = inside(index);
        if here == (index > 0 && inside(index - 1)) {
            if here && let Some(run) = runs.last_mut() {
                run.1 = index;
            }
            continue;
        }
        if here {
            runs.push((index, index));
            if index > 0 {
                constraints.push(format!(">={}", release.version));
            }
        } else {
            constraints.push(format!("<{}", release.version));
        }
        if index > 0 {
            boundaries.push(index);
        }
    }
    let names: Vec<String> = runs
        .iter()
        .map(|&(first, last)| {
            let (first_version, last_version) = (&releases[first].version, &releases[last].version);
            if first == last {
                first_version.clone()
            } else {
                format!("{first_version} to {last_version}")
            }
        })
        .collect();
    let joined = match names.split_last() {
        Some((last, rest)) if !rest.is_empty() => format!("{} and {last}", rest.join(", ")),
        _ => names.join(""),
    };
    let one = runs.len() == 1 && runs[0].0 == runs[0].1;
    Band {
        constraints,
        boundaries,
        first: runs.first().map_or(0, |run| run.0),
        last: runs.last().map_or(0, |run| run.1),
        text: format!("{} {joined}", if one { "Release" } else { "Releases" }),
        one,
    }
}

fn node_version(using: Option<&str>) -> Option<u64> {
    let using = using?;
    js::test(re!(r"^node\d+$"), using)
        .then(|| using[4..].parse().ok())
        .flatten()
}

/// `github-actions-runtime`, with the actions a gap scan added.
#[derive(Default)]
pub struct ActionsRuntime {
    pub additional: Vec<String>,
}

impl Importer for ActionsRuntime {
    fn id(&self) -> &str {
        "github-actions-runtime"
    }
    fn ecosystem(&self) -> &str {
        "github-actions"
    }
    fn description(&self) -> &str {
        "GitHub Actions releases that run on a Node.js runtime GitHub has retired, from each action's own metadata"
    }
    fn import(&self, context: &dyn Context) -> Result<Output> {
        let today = iso_date(context.now());
        let retired = |using: Option<&str>| {
            RETIRED_RUNTIMES
                .iter()
                .any(|runtime| Some(runtime.0) == using && runtime.1 <= today.as_str())
        };
        let mut rules = Vec::new();
        let mut notes = Vec::new();
        let mut up_to_date: Vec<String> = Vec::new();

        let mut actions: IndexMap<String, String> = IndexMap::new();
        let additional = self.additional.iter().map(String::as_str);
        for action in ACTION_CANDIDATES.into_iter().chain(additional) {
            actions
                .entry(action.to_lowercase())
                .or_insert_with(|| action.to_owned());
        }
        // Actions that share a repository name need the owner in their rule id.
        let repository = |action: &str| action.split('/').nth(1).map(str::to_owned);
        let names: Vec<Option<String>> = actions.keys().map(|a| repository(a)).collect();
        let id_name = |action: &str| {
            let lower = action.to_lowercase();
            let mut parts = lower.split('/');
            let owner = parts.next().unwrap_or_default();
            let repo = parts.next().unwrap_or_default();
            let shared = names.iter().filter(|n| n.as_deref() == Some(repo)).count() > 1;
            if shared && owner != "actions" {
                format!("{owner}.{repo}")
            } else {
                repo.to_owned()
            }
        };

        let mut ordered: Vec<&String> = actions.values().collect();
        ordered.sort_by(|a, b| js::cmp(a, b));
        for action in ordered {
            if !js::test(re!(r"^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$"), action) {
                notes.push(format!("Skipped {action}: not an owner/repo action name."));
                continue;
            }
            let (releases, major_tags) = match read_tags(context, action) {
                Ok(found) => found,
                Err(error) if error.0.contains("HTTP 401") || error.0.contains("HTTP 404") => {
                    notes.push(format!("Skipped {action}: the repository was not found."));
                    continue;
                }
                Err(error) => return Err(error),
            };
            let using = |release: &Release| release.tagged.using.clone();
            if releases.iter().all(|r| using(r).is_none()) {
                notes.push(format!(
                    "Skipped {action}: no action.yml was found at any release tag."
                ));
                continue;
            }
            if releases
                .iter()
                .all(|r| node_version(using(r).as_deref()).is_none())
            {
                let all: IndexSet<String> = releases
                    .iter()
                    .map(|r| using(r).unwrap_or_else(|| "unset".to_owned()))
                    .collect();
                let all = all.into_iter().collect::<Vec<_>>().join(", ");
                notes.push(format!(
                    "Skipped {action}: not a JavaScript action (runs.using is {all})."
                ));
                continue;
            }
            let supported = |release: &Release| {
                let using = release.tagged.using.as_deref();
                node_version(using).is_some() && !retired(using)
            };
            let Some(latest) = releases.last() else {
                continue;
            };
            if !supported(latest) {
                notes.push(format!(
                    "Skipped {action}: no release runs on a supported runtime yet (the latest, {}, uses {}).",
                    latest.version,
                    using(latest).as_deref().unwrap_or("undefined")
                ));
                continue;
            }
            let mut first = releases.len() - 1;
            while first > 0 && supported(&releases[first - 1]) {
                first -= 1;
            }
            let target = &releases[first];
            let runtimes: Vec<_> = RETIRED_RUNTIMES
                .iter()
                .filter(|runtime| {
                    retired(Some(runtime.0))
                        && releases
                            .iter()
                            .any(|r| using(r).as_deref() == Some(runtime.0))
                })
                .collect();
            if runtimes.is_empty() {
                up_to_date.push(action.clone());
                continue;
            }
            let manifest_source = |tagged: &Tagged| {
                let (tag, file) = (&tagged.tag, tagged.file);
                json!({
                    "title": format!("{action} {tag} action manifest"),
                    "url": format!("https://raw.githubusercontent.com/{action}/{tag}/{file}"),
                })
            };
            for &&(runtime, date, title, url) in &runtimes {
                let node = node_version(Some(runtime)).unwrap_or(0);
                let found = band(&releases, runtime);
                let moving: Vec<&(u64, Tagged)> = major_tags
                    .iter()
                    .filter(|entry| entry.1.using.as_deref() == Some(runtime))
                    .collect();
                let mut manifests: IndexMap<&str, Value> = IndexMap::new();
                for tagged in std::iter::once(&releases[found.first].tagged)
                    .chain(found.boundaries.iter().map(|&i| &releases[i].tagged))
                    .chain(std::iter::once(&target.tagged))
                    .chain(moving.iter().map(|entry| &entry.1))
                {
                    manifests.insert(&tagged.tag, manifest_source(tagged));
                }
                let mut sources = vec![json!({ "title": title, "url": url })];
                sources.extend(manifests.into_values());
                let runs = if found.one { "runs" } else { "run" };
                let mut extension = json!({});
                // supportedFromMajor goes with the range that ends where the supported releases start.
                if found.last + 1 == first {
                    extension["supportedFromMajor"] = json!(target.major);
                }
                extension["majorTags"] = json!(moving.iter().map(|e| e.0).collect::<Vec<_>>());
                rules.push(json!({
                    "id": format!("github-actions.{}.{runtime}", id_name(action)),
                    "ecosystem": "github-actions",
                    "purl": format!("pkg:github/{}", action.to_lowercase()),
                    "vers": format!("vers:semver/{}", found.constraints.join("|")),
                    "event": "end-of-support",
                    "title": format!("Unsupported {action} Node.js {node} runtime"),
                    "summary": format!("{} of {action} {runs} on Node.js {node}. GitHub removed Node.js {node} from Actions runners on {date}.", found.text),
                    "severity": "high",
                    "replacement": format!("{action}@v{} or later", target.major),
                    "deadline": date,
                    "sources": sources,
                    "x-github-actions": extension,
                }));
            }
        }
        if !up_to_date.is_empty() {
            notes.push(format!(
                "No release uses a retired runtime, so no rule (remove them from ACTION_CANDIDATES if they stay that way): {}.",
                up_to_date.join(", ")
            ));
        }
        let mut output = drafted(rules, notes);
        if !self.additional.is_empty()
            && let Output::Drafts(drafts) = &mut output
        {
            drafts.observed_purls = Some(
                up_to_date
                    .iter()
                    .map(|name| format!("pkg:github/{name}"))
                    .collect(),
            );
        }
        Ok(output)
    }
}

fn gem_api_url(name: &str) -> String {
    format!(
        "https://rubygems.org/api/v1/gems/{}.json",
        encode_component(name)
    )
}

/// The repository a gem's own metadata names. A fork often keeps the upstream URL, so the
/// repository must also carry the gem's name before its archive flag counts.
pub fn gem_repository(name: &str, metadata: &Value) -> Option<(String, &'static str)> {
    let comparable = |name: &str| name.to_lowercase().replace('_', "-");
    let pattern = re!(
        r"^https?:\/\/(?:www\.)?github\.com\/([\w.-]+)\/([\w.-]+?)(?:\.git)?(?:[/#?]|$)",
        "i"
    );
    [
        ("source_code_uri", "/source_code_uri"),
        ("homepage_uri", "/homepage_uri"),
    ]
    .into_iter()
    .find_map(|(key, pointer)| {
        let found = js::first(pattern, metadata[key].as_str()?)?;
        (comparable(js::group(&found, 2)) == comparable(name)).then(|| {
            let repository = format!("{}/{}", js::group(&found, 1), js::group(&found, 2));
            (repository.to_lowercase(), pointer)
        })
    })
}

/// `github.com/owner/repo` is the whole identity of a Swift package.
pub fn swift_repository(name: &str) -> Option<String> {
    js::first(re!(r"^github\.com\/([\w.-]+\/[\w.-]+)$", "i"), name)
        .map(|found| js::group(&found, 1).to_lowercase())
}

fn importer_id(kind: &str) -> &'static str {
    if kind == "gem" {
        "rubygems-archived"
    } else {
        "swiftpm-archived"
    }
}

fn selection_path(kind: &str) -> String {
    format!("tools/importers/selection/{}.json", importer_id(kind))
}

pub struct RepositoryArchived {
    /// `gem` or `swift`.
    kind: &'static str,
    names: Names,
}

impl RepositoryArchived {
    pub fn selected(kind: &'static str, root: &Path) -> Self {
        let names = Names::Selected(root.join(selection_path(kind)));
        Self { kind, names }
    }

    pub fn of(kind: &'static str, names: &[&str]) -> Self {
        let names = Names::Given(names.iter().map(|n| (*n).to_owned()).collect());
        Self { kind, names }
    }

    fn packages(&self) -> Result<Vec<String>> {
        Ok(match &self.names {
            Names::Given(names) => names.clone(),
            Names::Selected(path) => serde_json::from_value(read_json(path)?["packages"].clone())?,
        })
    }

    /// The selected package count, zero when the selection cannot be read.
    pub fn count(&self) -> u64 {
        self.packages().map_or(0, |packages| packages.len() as u64)
    }
}

impl Importer for RepositoryArchived {
    fn id(&self) -> &str {
        importer_id(self.kind)
    }
    fn ecosystem(&self) -> &str {
        if self.kind == "gem" { "ruby" } else { "swift" }
    }
    fn description(&self) -> &str {
        if self.kind == "gem" {
            "Archived source repositories of RubyGems packages"
        } else {
            "Archived source repositories of SwiftPM packages"
        }
    }
    fn import(&self, context: &dyn Context) -> Result<Output> {
        let gem = self.kind == "gem";
        let mut notes = Vec::new();
        let mut packages: IndexMap<String, String> = IndexMap::new();
        let mut names = self.packages()?;
        names.sort_by(|a, b| js::cmp(a, b));
        names.dedup();
        for name in names {
            let repository = if gem {
                match fetch_json(context, &gem_api_url(&name), &FetchOptions::default()) {
                    Ok(metadata) => gem_repository(&name, &metadata).map(|found| found.0),
                    Err(error) if not_found(&error) => None,
                    Err(error) => return Err(error),
                }
            } else {
                swift_repository(&name)
            };
            match repository {
                Some(repository) => {
                    packages.insert(name, repository);
                }
                None => notes.push(format!(
                    "{name}: no GitHub repository of its own is declared."
                )),
            }
        }
        let mut wanted: Vec<String> = packages.values().cloned().collect();
        wanted.sort_by(|a, b| js::cmp(a, b));
        wanted.dedup();
        let repositories = inspect_actions(context, &wanted, Some("archived"))?;
        let ecosystem = self.ecosystem().to_owned();
        let today = iso_date(context.now());
        let mut rules = Vec::new();
        for (name, repository) in &packages {
            if repositories
                .get(repository)
                .is_none_or(|r| r["isArchived"] != true)
            {
                continue;
            }
            let api_url = format!("{GITHUB_API}/repos/{repository}");
            let metadata = fetch_json(context, &api_url, &github_json())?;
            if metadata["full_name"]
                .as_str()
                .map(str::to_lowercase)
                .as_ref()
                != Some(repository)
            {
                return Err(Error(format!(
                    "GitHub returned a different repository for {repository}."
                )));
            }
            if metadata["archived"] != true {
                continue;
            }
            let (namespace, short) = match name.rsplit_once('/') {
                Some((namespace, short)) => (Some(namespace.to_owned()), short),
                None => (None, name.as_str()),
            };
            let fail = |error: velella_ebb::errors::EbbError| Error(error.message);
            let purl = format_purl(&PackageUrl {
                kind: self.kind.to_owned(),
                name: short.to_owned(),
                namespace,
                ..PackageUrl::default()
            })
            .map_err(fail)?;
            let label = if gem { name } else { repository };
            let slug = js::replace_all(re!(r"[^a-z0-9]+"), &label.to_lowercase(), |_| {
                "-".to_owned()
            });
            let mut sources = vec![
                json!({ "title": format!("GitHub archived flag: {repository}"), "url": api_url }),
            ];
            if gem {
                sources.push(json!({ "title": format!("RubyGems metadata: {name}"), "url": gem_api_url(name) }));
            }
            for source in &mut sources {
                source["accessedAt"] = json!(today);
            }
            rules.push(json!({
                "id": format!("{ecosystem}.{}.{slug}.repository-archived", if gem { "gem" } else { "package" }),
                "ecosystem": ecosystem,
                "purl": purl,
                "vers": if gem { "vers:gem/*" } else { "vers:semver/*" },
                "event": ARCHIVE_EVENT,
                "title": format!("{} has an archived source repository", parse_purl(&purl).map_err(fail)?.name),
                "summary": format!("The owner archived {repository}, the repository {label} is published from. The archive flag does not give a retirement date."),
                "severity": "medium",
                "confidence": "likely",
                "confidenceNote": "GitHub's archive flag identifies the owner action but gives no effective retirement date.",
                "noDeadline": no_deadline(&api_url, context.now()),
                "noSuccessor": no_successor(&api_url),
                "sources": sources,
            }));
        }
        Ok(drafted(rules, notes))
    }
}

/// The coverage metric of one repository-archived cohort.
pub fn coverage_report(
    kind: &str,
    selection: &Value,
    rules: &[Value],
    notes: usize,
    today: &str,
) -> Value {
    let packages = list(selection, "packages").len();
    let verified: Vec<Value> = rules
        .iter()
        .map(|rule| json!({ "id": rule["id"], "purl": rule["purl"] }))
        .collect();
    crate::metrics::metric(json!({
        "date": today,
        "selection": { "path": selection_path(kind), "query": selection["selectionQuery"] },
        "coverage": { "numerator": rules.len(), "denominator": packages },
        "verified": verified,
        "unresolved": {
            "noRepository": notes,
            "notArchived": packages.saturating_sub(notes + rules.len()),
        },
        "freshness": { "accessedAt": today, "maxAgeDays": 30 },
    }))
}

/// Reads both frozen cohorts live and writes their coverage.
pub fn repository_archived_main() -> Result<()> {
    live(token(), |context| {
        for kind in ["gem", "swift"] {
            let selection = read_json(Path::new(&selection_path(kind)))?;
            let importer = RepositoryArchived::selected(kind, Path::new("."));
            let Output::Drafts(drafts) = importer.import(context)? else {
                continue;
            };
            let rules: Vec<Value> = drafts.rules.into_iter().map(Value::Object).collect();
            let report = coverage_report(
                kind,
                &selection,
                &rules,
                drafts.notes.len(),
                &iso_date(context.now()),
            );
            let path = format!("metrics/coverage/{}.json", importer_id(kind));
            output::write_file(Path::new(&path), output::json_text(&report)?)?;
            let ids: Vec<&str> = rules.iter().map(|rule| text(rule, "id")).collect();
            println!("{path} {}", ids.join(" "));
        }
        Ok(())
    })
}

const RUNNER_README_URL: &str =
    "https://raw.githubusercontent.com/actions/runner-images/main/README.md";
const README_PAGE: &str = "https://github.com/actions/runner-images#available-images";
const RUNNER_REPO: &str = "actions/runner-images";

/// "November 2nd, 2026" → "2026-11-02".
pub fn parse_long_date(value: &str) -> Option<String> {
    const MONTHS: [&str; 12] = [
        "January",
        "February",
        "March",
        "April",
        "May",
        "June",
        "July",
        "August",
        "September",
        "October",
        "November",
        "December",
    ];
    let found = js::first(
        re!(r"\b([A-Z][a-z]+)\s+(\d{1,2})(?:st|nd|rd|th)?,\s*(\d{4})\b"),
        value,
    )?;
    let month = MONTHS.iter().position(|m| *m == js::group(&found, 1))?;
    let date = format!(
        "{}-{:02}-{:0>2}",
        js::group(&found, 3),
        month + 1,
        js::group(&found, 2)
    );
    is_iso(&date).then_some(date)
}

#[derive(serde::Serialize, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ImageRow {
    pub image: String,
    pub labels: Vec<String>,
    /// The announcement issue the README links from a `deprecated` badge.
    pub issue: Option<u64>,
}

fn backticked(text: &str) -> Vec<String> {
    js::matches(re!(r"`([^`]+)`"), text)
        .iter()
        .map(|found| js::group(found, 1).to_owned())
        .collect()
}

/// The rows of the "Available Images" table in the runner-images README.
pub fn parse_image_table(readme: &str) -> Vec<ImageRow> {
    let section = js::first(
        re!(r"(?m)^## Available Images\s*$([\s\S]*?)(?=^#{1,3} )"),
        readme,
    )
    .map(|found| js::group(&found, 1).to_owned())
    .unwrap_or_default();
    let mut rows = Vec::new();
    for line in section.split('\n') {
        if !line.starts_with('|')
            || js::test(re!(r"^\|\s*-"), line)
            || js::test(re!(r"^\|\s*Image\s*\|"), line)
        {
            continue;
        }
        let parts: Vec<&str> = line.split('|').collect();
        let cells: Vec<&str> = parts[1..parts.len().saturating_sub(1).max(1)]
            .iter()
            .map(|cell| js::trim(cell))
            .collect();
        if cells.len() < 3 {
            continue;
        }
        let first = cells[0];
        let image = first.split('[').next().unwrap_or_default();
        let image = image.split("<br>").next().unwrap_or_default();
        rows.push(ImageRow {
            image: js::trim(image).to_owned(),
            labels: backticked(cells[2]),
            issue: js::first(
                re!(
                    r"\[!\[deprecated\][^\]]*\]\(https:\/\/github\.com\/actions\/runner-images\/issues\/(\d+)\)"
                ),
                first,
            )
            .and_then(|found| js::group(&found, 1).parse().ok())
            .filter(|issue| *issue != 0),
        });
    }
    rows
}

fn image_table(context: &dyn Context) -> Result<Vec<ImageRow>> {
    let rows = parse_image_table(&context.fetch_text(RUNNER_README_URL, &FetchOptions::default())?);
    if rows.is_empty() {
        return Err(Error::new(
            "The runner-images README has no Available Images table this importer can read.",
        ));
    }
    Ok(rows)
}

fn issue_url(issue: u64) -> String {
    format!("{GITHUB_API}/repos/{RUNNER_REPO}/issues/{issue}")
}

/// Announcements reviewed by hand. A dated reading is valid only for the exact reviewed body.
fn reviewed_announcements() -> Vec<Value> {
    let changelog = "https://github.blog/changelog";
    let issues = "https://github.com/actions/runner-images/issues";
    let value = json!([
        {
            "issue": 3287, "replacement": { "ubuntu-16.04": "ubuntu-latest" },
            "replacements": ["ubuntu-latest"], "labels": ["ubuntu-16.04"], "deadline": "2021-09-20",
            "bodySha256": "33074468d9996e1a637ceda8530ff62e437a4b58c2e50ee842ef77e431132f66",
        },
        {
            "issue": 5238, "replacement": { "windows-2016": "windows-2022 or later" },
            "replacements": ["windows-latest", "windows-2022"], "labels": ["windows-2016"],
        },
        {
            "issue": 5583, "replacement": { "macos-10.15": "macos-latest" },
            "replacements": ["macos-latest"], "labels": ["macos-10.15"],
        },
        {
            "issue": 6002, "replacement": { "ubuntu-18.04": "ubuntu-latest" },
            "replacements": ["ubuntu-latest", "ubuntu-22.04"], "labels": ["ubuntu-18.04"],
            "deadline": "2023-04-03",
            "bodySha256": "f55a9030cf8dbc0d3724229fbf4a19bc179fa042f794a4be77a088fe1315f60b",
            "additionalSources": [{
                "title": "Runner Images maintainer confirmation of the Ubuntu 18.04 shutdown",
                "url": format!("{issues}/6002#issuecomment-1494311734"),
            }],
        },
        {
            "issue": 10097, "replacement": { "macos-11": "macos-latest" },
            "replacements": ["macos-latest"], "labels": ["macos-11"], "deadline": "2024-06-28",
            "bodySha256": "a5081462b4d9629fcbc9b368bf375a05685b8209fb541782aa30e4d739c7d7e8",
            "additionalSources": [
                {
                    "title": "GitHub Changelog: macOS 11 removal on June 28, 2024",
                    "url": format!("{changelog}/2024-05-20-actions-upcoming-changes-to-github-hosted-macos-runners/#macos-11-deprecation-and-removal"),
                },
                {
                    "title": "Runner Images maintainer confirms macOS 11 deprecation completed",
                    "url": format!("{issues}/10097#issuecomment-2210754157"),
                },
                {
                    "title": "python-casacore reports the macos-11 runner stopped on June 28, 2024",
                    "url": "https://github.com/casacore/python-casacore/pull/271",
                },
            ],
        },
        {
            "issue": 10721, "replacement": { "macos-12": "macos-latest" },
            "replacements": ["macos-latest", "macos-15"], "labels": ["macos-12"],
        },
        {
            "issue": 11101, "replacement": { "ubuntu-20.04": "ubuntu-24.04 or later" },
            "replacements": ["ubuntu-latest", "ubuntu-22.04", "ubuntu-24.04"], "labels": ["ubuntu-20.04"],
        },
        {
            "issue": 12045, "replacement": { "windows-2019": "windows-2022 or later" },
            "replacements": ["windows-2022", "windows-2025"], "labels": ["windows-2019"],
        },
        {
            "issue": 13046, "replacement": { "macos-13": "macos-15-intel" },
            "replacements": ["macos-latest", "macos-15"], "alternatives": ["macos-15-intel"],
            "labels": ["macos-13"],
            // GitHub Actions still warned on December 8, 2025 before reporting retirement that day.
            "deadline": "2025-12-08",
            "bodySha256": "bf0d9c630b17a3b286174a328fcd07659ccf3548c2938f0b6b31620d9a43f0f5",
        },
        {
            "issue": 13518,
            "replacement": { "macos-14": "macos-26 or later", "macos-14-xlarge": "macos-26-xlarge" },
            "replacements": ["macos-latest", "macos-15", "macos-26"],
            "labels": ["macos-14", "macos-14-large", "macos-14-xlarge"],
            "byLabel": {
                "macos-14": { "replacements": ["macos-latest", "macos-15", "macos-26"] },
                "macos-14-large": { "replacements": ["macos-latest", "macos-15", "macos-26"] },
                "macos-14-xlarge": { "replacements": ["macos-15-xlarge", "macos-26-xlarge"] },
            },
            "labelSources": { "macos-14-xlarge": [{
                "title": "GitHub Changelog: macOS 14 runner image retirement",
                "url": format!("{changelog}/2026-10-01-github-actions-macos-14-runner-image-retirement/"),
            }] },
        },
        {
            "issue": 14254,
            "replacement": { "ubuntu-22.04": "ubuntu-24.04 or later", "ubuntu-22.04-arm": "ubuntu-24.04-arm or later" },
            "labels": ["ubuntu-22.04", "ubuntu-22.04-arm"],
            "byLabel": {
                "ubuntu-22.04": { "replacements": ["ubuntu-24.04", "ubuntu-26.04", "ubuntu-latest"] },
                "ubuntu-22.04-arm": { "replacements": ["ubuntu-24.04-arm", "ubuntu-26.04-arm"] },
            },
        },
        {
            "issue": 15456,
            "replacement": { "macos-15": "macos-26 or later", "macos-15-xlarge": "macos-26-xlarge" },
            "labels": ["macos-15", "macos-15-intel", "macos-15-large", "macos-15-xlarge"],
            "byLabel": {
                "macos-15": { "replacements": ["macos-26", "macos-latest"], "alternatives": ["xcode-27"] },
                "macos-15-xlarge": { "replacements": ["macos-26-xlarge"], "alternatives": ["xcode-27-xlarge"] },
            },
        },
    ]);
    value.as_array().cloned().unwrap_or_default()
}

/// The body under a `###` heading.
fn section(body: &str, heading: &str) -> String {
    let pattern = js::known(
        &format!(r"(?m)^###\s*{heading}\s*$([\s\S]*?)(?=^### |(?![\s\S]))"),
        "i",
    );
    js::first(&pattern, body)
        .map(|found| js::trim(js::group(&found, 1)).to_owned())
        .unwrap_or_default()
}

fn read_day(value: &str) -> Option<String> {
    let iso = js::first(re!(r"\b\d{4}-\d{2}-\d{2}\b"), value)
        .map(|found| js::group(&found, 0).to_owned());
    let day = iso.or_else(|| {
        js::first(re!(r"^(\d{1,2})\/(\d{1,2})\/(\d{4})$"), js::trim(value)).map(|found| {
            format!(
                "{}-{:0>2}-{:0>2}",
                js::group(&found, 3),
                js::group(&found, 1),
                js::group(&found, 2)
            )
        })
    });
    day.filter(|day| is_iso(day))
        .or_else(|| parse_long_date(value))
}

/// A date qualified for GitHub Actions wins over a general or Azure-only date.
pub fn runner_retirement_date(body: &str) -> Option<String> {
    let struck = js::replace_all(
        re!(r"~~[^~]+~~|(?<!~)~[^~]+~"),
        &section(body, "Target date"),
        |_| String::new(),
    );
    let lines: Vec<&str> = struck
        .split('\n')
        .map(js::trim)
        .filter(|line| !line.is_empty())
        .collect();
    let github: Vec<&str> = lines
        .iter()
        .copied()
        .filter(|line| {
            js::test(
                re!(r"^GitHub(?: Actions)?(?:\s*\([^)]*\))?\s*[:-]", "i"),
                line,
            )
        })
        .collect();
    let mut general = Vec::new();
    for (index, line) in lines.iter().enumerate() {
        let named = js::first(
            re!(
                r"^(?:-\s*)?(?:Final )?Retirement(?:\s+date)?(?:\s*\([^)]*\))?:\s*(.*)$",
                "i"
            ),
            line,
        );
        if let Some(named) = named {
            let value = js::group(&named, 1);
            general.push(if value.is_empty() {
                lines.get(index + 1).copied().unwrap_or_default()
            } else {
                value
            });
        } else if lines.len() == 1 && js::test(re!(r"^(?:[0-9]|[A-Z][a-z]+\s+[0-9])"), line) {
            general.push(line);
        }
    }
    let chosen = if github.is_empty() { general } else { github };
    let mut dates: IndexSet<String> = chosen.into_iter().filter_map(read_day).collect();
    (dates.len() == 1).then(|| dates.pop()).flatten()
}

pub fn runner_purl(label: &str) -> String {
    format!("pkg:generic/github-runner/{label}")
}

struct Status {
    issue: u64,
    label: String,
    deadline: Option<String>,
    reason: Option<String>,
}

fn collect_announcements(
    context: &dyn Context,
    reviewed: &[Value],
) -> Result<(Vec<Status>, IndexMap<u64, Value>)> {
    let table = image_table(context)?;
    let strings = |value: &Value| -> Vec<String> {
        value
            .as_array()
            .into_iter()
            .flatten()
            .filter_map(|v| v.as_str().map(str::to_owned))
            .collect()
    };
    let mut by_issue: IndexMap<u64, (Value, Vec<String>)> = reviewed
        .iter()
        .map(|entry| {
            let issue = entry["issue"].as_u64().unwrap_or(0);
            (issue, (entry.clone(), strings(&entry["labels"])))
        })
        .collect();
    for row in table {
        let Some(issue) = row.issue else { continue };
        by_issue
            .entry(issue)
            .or_insert_with(|| (Value::Null, Vec::new()))
            .1
            .extend(row.labels);
    }
    by_issue.sort_keys();
    let mut responses = IndexMap::new();
    let mut rows = Vec::new();
    let options = github_json();
    for (issue, (entry, mut labels)) in by_issue {
        let announcement = fetch_json(context, &issue_url(issue), &options)?;
        let (true, true, Some(body)) = (
            announcement["number"] == issue,
            announcement["title"].is_string(),
            announcement["body"].as_str(),
        ) else {
            return Err(Error(format!("Invalid runner announcement #{issue}.")));
        };
        let body = body.to_owned();
        responses.insert(issue, announcement);
        let reviewed_day = entry["deadline"].as_str();
        let deadline = match reviewed_day {
            Some(day) => (entry["bodySha256"] == sha256(body.as_bytes())).then(|| day.to_owned()),
            None => runner_retirement_date(&body),
        };
        let supports = reviewed_day.is_some()
            || js::test(
                re!(r"-\s*\[x\]\s*GitHub Actions", "i"),
                &section(&body, "Platforms affected"),
            )
            || section(&body, "Breaking changes").contains("GitHub Actions");
        let reason = entry["reason"]
            .as_str()
            .or_else(|| {
                (entry["bodySha256"].is_string() && deadline.is_none()).then_some(
                    "The reviewed announcement body changed. Verify the retirement date again.",
                )
            })
            .or_else(|| {
                (!supports).then_some(
                    "The announcement does not verify GitHub Actions as an affected platform.",
                )
            })
            .or_else(|| {
                deadline
                    .is_none()
                    .then_some("The announcement has no unambiguous GitHub Actions retirement day.")
            })
            .map(str::to_owned);
        labels.sort_by(|a, b| js::cmp(a, b));
        labels.dedup();
        let pattern = re!(r"^(?:ubuntu|macos|windows|xcode)-[0-9][a-z0-9.-]*$");
        for label in labels.into_iter().filter(|label| js::test(pattern, label)) {
            rows.push(Status {
                issue,
                label,
                deadline: reason.is_none().then(|| deadline.clone()).flatten(),
                reason: reason.clone(),
            });
        }
    }
    Ok((rows, responses))
}

pub struct RunnerImages {
    reviewed: Vec<Value>,
}

impl Default for RunnerImages {
    fn default() -> Self {
        Self {
            reviewed: reviewed_announcements(),
        }
    }
}

impl RunnerImages {
    pub fn reviewed(reviewed: Vec<Value>) -> Self {
        Self { reviewed }
    }
}

impl Importer for RunnerImages {
    fn id(&self) -> &str {
        "runner-images"
    }
    fn ecosystem(&self) -> &str {
        "github-actions"
    }
    fn description(&self) -> &str {
        "GitHub-hosted runner labels with an announced retirement date"
    }
    fn import(&self, context: &dyn Context) -> Result<Output> {
        let today = iso_date(context.now());
        let (rows, responses) = collect_announcements(context, &self.reviewed)?;
        let mut rules: Vec<Value> = Vec::new();
        let mut notes = Vec::new();
        for Status {
            issue,
            label,
            deadline,
            reason,
        } in rows
        {
            let Some(deadline) = deadline else {
                notes.push(format!(
                    "{label} (#{issue}): {}",
                    reason.as_deref().unwrap_or("undefined")
                ));
                continue;
            };
            // Reissued announcements must cite one retirement day per label.
            let purl = runner_purl(&label);
            if let Some(existing) = rules.iter().find(|rule| rule["purl"] == purl) {
                if existing["deadline"] != deadline {
                    return Err(Error(format!("Conflicting retirement dates for {label}.")));
                }
                continue;
            }
            let retired = deadline <= today;
            let entry = self
                .reviewed
                .iter()
                .find(|item| item["issue"] == issue)
                .unwrap_or(&Value::Null);
            let moves = if entry["byLabel"].is_object() {
                &entry["byLabel"][&label]
            } else {
                entry
            };
            let replacements: Vec<Value> = [
                ("replacements", "successor"),
                ("alternatives", "alternative"),
            ]
            .iter()
            .flat_map(|(key, kind)| {
                list(moves, key).iter().filter_map(Value::as_str).map(
                    move |name| json!({ "purl": runner_purl(name), "name": name, "kind": kind }),
                )
            })
            .collect();
            let title = responses.get(&issue).map_or("", |r| text(r, "title"));
            let mut sources = vec![json!({
                "title": js::prefix(title, 200),
                "url": format!("https://github.com/{RUNNER_REPO}/issues/{issue}"),
            })];
            sources.extend_from_slice(list(entry, "additionalSources"));
            sources.extend_from_slice(list(&entry["labelSources"], &label));
            let mut rule = json!({
                "id": format!("github-actions.runner.{}", label.replace('.', "-")),
                "ecosystem": "github-actions",
                "purl": purl,
                "vers": "vers:semver/*",
                "event": if retired { "removed" } else { "scheduled-end-of-life" },
                "title": format!("GitHub Actions runner {label} is {}", if retired { "retired" } else { "scheduled for removal" }),
                "summary": format!("GitHub's announcement dates the retirement of the {label} hosted runner label to {deadline}."),
                "severity": if retired { "high" } else { "low" },
                "deadline": deadline,
                "confidence": "likely",
                "confidenceNote": "The retirement date comes from one GitHub announcement for this exact runner label.",
                "sources": sources,
                "x-github-runners": { "labels": [label] },
            });
            put(
                &mut rule,
                "replacement",
                entry["replacement"][&label]
                    .as_str()
                    .filter(|r| !r.is_empty()),
            );
            put(
                &mut rule,
                "replacements",
                (!replacements.is_empty()).then_some(replacements),
            );
            rules.push(rule);
        }
        Ok(drafted(rules, notes))
    }
}

/// The Azure Pipelines vmImage label that has no size or architecture suffix, e.g. `macos-14`.
fn azure_family_version(labels: &[String]) -> Option<(&str, &str, &str)> {
    let base = labels
        .iter()
        .filter(|label| js::test(re!(r"^(ubuntu|macos|windows)-[\d.]+$"), label))
        .min_by_key(|label| label.len())?;
    let (family, version) = base.split_once('-')?;
    Some((family, version, base))
}

fn mitigation(body: &str, label: &str) -> Option<String> {
    let section = js::first(
        re!(r"###\s*Mitigation ways\s*\n([\s\S]*?)(?=\n###|$)"),
        body,
    )
    .map(|found| js::group(&found, 1).to_owned())
    .unwrap_or_default();
    let quoted = format!("`{label}`");
    let line = section.split('\n').find(|line| line.contains(&quoted))?;
    let targets: Vec<String> = backticked(line)
        .into_iter()
        .filter(|target| target != label)
        .collect();
    (!targets.is_empty()).then(|| targets.join(", "))
}

pub struct CiImages;

impl Importer for CiImages {
    fn id(&self) -> &str {
        "ci-images-1"
    }
    fn ecosystem(&self) -> &str {
        "ci-images"
    }
    fn description(&self) -> &str {
        "Azure Pipelines hosted images the runner-images announcements retire, filtered to Azure DevOps"
    }
    fn import(&self, context: &dyn Context) -> Result<Output> {
        let today = iso_date(context.now());
        let mut rules = Vec::new();
        let mut notes = Vec::new();
        let rows = image_table(context)?;
        let mut by_issue: IndexMap<u64, Vec<&ImageRow>> = IndexMap::new();
        for row in &rows {
            if let Some(issue) = row.issue {
                by_issue.entry(issue).or_default().push(row);
            }
        }
        if by_issue.is_empty() {
            notes.push("No image in the README is marked deprecated.".to_owned());
        }
        by_issue.sort_keys();
        let options = FetchOptions {
            accept: Some(GITHUB_JSON.to_owned()),
            ..FetchOptions::default()
        };
        for (issue, group) in by_issue {
            let mut labels: Vec<String> = group.iter().flat_map(|row| row.labels.clone()).collect();
            labels.sort_by(|a, b| js::cmp(a, b));
            labels.dedup();
            // `macOS 14` and `macOS 14 Arm64` share one announcement and one Azure family.
            let image = &group[0].image;
            let name = js::first(re!(r"\s+arm64$", "i"), image)
                .and_then(|found| found.get(0))
                .map_or(&image[..], |found| &image[..found.start()]);
            let skipped = |why: &str| format!("Skipped {name} (issue #{issue}): {why}");
            let Some((family, version, label)) = azure_family_version(&labels) else {
                notes.push(skipped("it has no Azure Pipelines vmImage label."));
                continue;
            };
            let announcement = fetch_json(context, &issue_url(issue), &options)?;
            let body = text(&announcement, "body");
            if !js::test(re!(r"-\s*\[x\]\s*Azure DevOps"), body) {
                notes.push(skipped(
                    "its announcement does not list Azure DevOps as affected.",
                ));
                continue;
            }
            let target = js::first(re!(r"###\s*Target date\s*\n([\s\S]*?)(?=\n###|$)"), body)
                .map(|found| js::group(&found, 1).to_owned())
                .unwrap_or_default();
            let retirement = js::first(re!(r"(?m)^\s*Retirement:\s*(.+)$"), &target)
                .and_then(|found| parse_long_date(js::group(&found, 1)));
            let Some(retirement) = retirement else {
                notes.push(skipped("its announcement has no readable Retirement date."));
                continue;
            };
            let retired = retirement <= today;
            let Some(replacement) = mitigation(body, label) else {
                notes.push(skipped("its announcement names no replacement label."));
                continue;
            };
            let title = announcement["title"]
                .as_str()
                .map_or_else(|| format!("{name} image retirement"), str::to_owned);
            let title = format!("Announcement: {title}");
            let url = announcement["html_url"].as_str().map_or_else(
                || format!("https://github.com/{RUNNER_REPO}/issues/{issue}"),
                str::to_owned,
            );
            let state = if retired {
                "retired"
            } else {
                "scheduled for removal"
            };
            let when = if retired {
                "retired".to_owned()
            } else {
                format!("scheduled for removal on {retirement}")
            };
            rules.push(json!({
                "id": format!("ci-images.azure-pipelines.{family}-{version}"),
                "ecosystem": "ci-images",
                "purl": format!("pkg:generic/azure-pipelines/{family}-image"),
                "vers": format!("vers:intdot/{version}"),
                "event": if retired { "removed" } else { "scheduled-end-of-life" },
                "title": format!("Azure Pipelines {name} hosted image is {state}"),
                "summary": format!("The {name} hosted image is {when}, per the runner-images announcement."),
                "severity": if retired { "high" } else { "low" },
                "replacement": replacement,
                "deadline": retirement,
                "sources": [
                    { "title": js::prefix(&title, 200), "url": url },
                    { "title": "GitHub-hosted runner images", "url": README_PAGE },
                ],
            }));
        }
        let empty = rules.is_empty();
        let mut output = drafted(rules, notes);
        if empty && let Output::Drafts(drafts) = &mut output {
            drafts.source_rows = Some(rows.len() as u64);
        }
        Ok(output)
    }
}
