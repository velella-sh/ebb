//! Ported from `helm-deprecated.ts`, with the publisher list of `selection/helm-publishers.ts`.

use super::helm_publishers::GITHUB_HELM_PUBLISHERS;
use super::{drafted, list, put, read_json, read_text, text, yaml};
use crate::importers::registry_text::no_deadline;
use crate::importers::{Context, FetchOptions, Importer, Output, Redirect, iso_date};
use crate::js::{self, re};
use crate::{Error, Result, output, recording};
use chrono::{DateTime, NaiveDate, NaiveDateTime, Utc};
use indexmap::{IndexMap, IndexSet};
use serde_json::{Map, Value, json};
use std::cmp::Ordering;
use std::path::{Path, PathBuf};
use velella_ebb::vers::semver::{compare_strict_semver, is_valid_strict_semver};

const SELECTION_PATH: &str = "tools/importers/selection/helm-top.json";

// Reviewed publisher locations. An Artifact Hub result cannot add to this allowlist.
const OTHER_PUBLISHERS: [(&str, &str); 17] = [
    ("argo", "https://argoproj.github.io/argo-helm"),
    (
        "atlassian-data-center",
        "https://atlassian.github.io/data-center-helm-charts",
    ),
    ("aws", "https://aws.github.io/eks-charts"),
    ("bitnami", "https://charts.bitnami.com/bitnami"),
    ("cert-manager", "https://charts.jetstack.io"),
    (
        "community-charts",
        "https://community-charts.github.io/helm-charts",
    ),
    (
        "deliveryhero",
        "https://raw.githubusercontent.com/deliveryhero/helm-charts/refs/heads/master/",
    ),
    ("elastic", "https://helm.elastic.co"),
    ("grafana", "https://grafana.github.io/helm-charts"),
    ("groundhog2k", "https://groundhog2k.github.io/helm-charts/"),
    ("hashicorp", "https://helm.releases.hashicorp.com"),
    (
        "ingress-nginx",
        "https://kubernetes.github.io/ingress-nginx",
    ),
    (
        "istio-official",
        "https://istio-release.storage.googleapis.com/charts",
    ),
    ("kubelauncher", "https://kubelauncher.github.io/charts"),
    (
        "prometheus-community",
        "https://prometheus-community.github.io/helm-charts",
    ),
    (
        "stevehipwell",
        "https://stevehipwell.github.io/helm-charts/",
    ),
    (
        "victoriametrics",
        "https://victoriametrics.github.io/helm-charts/",
    ),
];

fn approved_publishers() -> IndexMap<String, String> {
    GITHUB_HELM_PUBLISHERS
        .iter()
        .chain(&OTHER_PUBLISHERS)
        .map(|(name, url)| ((*name).to_owned(), (*url).to_owned()))
        .collect()
}

/// The index of a publisher; two publishers confirmed that theirs moved to another origin.
fn index_url(publisher: &str) -> String {
    match publisher {
        "https://charts.bitnami.com/bitnami" => {
            "https://repo.broadcom.com/bitnami-files/index.yaml".to_owned()
        }
        "https://stevehipwell.github.io/helm-charts/" => {
            "https://steve.hipwell.xyz/helm-charts/index.yaml".to_owned()
        }
        _ => format!(
            "{}/index.yaml",
            publisher.strip_suffix('/').unwrap_or(publisher)
        ),
    }
}

/// The index of an allowlisted publisher, or `None` for a repository name outside the allowlist.
pub fn helm_index_url(repository: &str) -> Option<String> {
    approved_publishers()
        .get(repository)
        .map(|url| index_url(url))
}

pub fn helm_chart_purl(repository: &str, name: &str) -> String {
    format!("pkg:generic/helm-chart/{repository}/{name}")
}

struct Release {
    version: String,
    deprecated: bool,
    created: Option<String>,
    description: Option<String>,
}

fn date_parses(value: &str) -> bool {
    DateTime::parse_from_rfc3339(value).is_ok()
        || NaiveDateTime::parse_from_str(value, "%Y-%m-%dT%H:%M:%S%.f").is_ok()
        || value.parse::<NaiveDate>().is_ok()
}

fn release(entry: &Value) -> Option<Release> {
    let version = entry["version"]
        .as_str()
        .filter(|version| is_valid_strict_semver(version))?;
    let deprecated = match entry.get("deprecated") {
        None => false,
        Some(Value::Bool(flag)) => *flag,
        Some(_) => return None,
    };
    Some(Release {
        version: version.to_owned(),
        deprecated,
        created: entry["created"]
            .as_str()
            .filter(|created| date_parses(created))
            .map(str::to_owned),
        description: entry["description"].as_str().map(str::to_owned),
    })
}

fn compare(left: &str, right: &str) -> Ordering {
    compare_strict_semver(left, right).map_or(Ordering::Equal, |order| order.cmp(&0))
}

/// The releases of one chart, newest first; `None` when an entry is unreadable or two disagree.
fn releases(value: Option<&Value>) -> Option<Vec<Release>> {
    let entries = value?.as_array().filter(|entries| !entries.is_empty())?;
    let mut sorted: Vec<Release> = entries.iter().map(release).collect::<Option<_>>()?;
    sorted.sort_by(|a, b| compare(&b.version, &a.version));
    let conflict = sorted.windows(2).any(|pair| {
        compare(&pair[1].version, &pair[0].version).is_eq()
            && pair[1].deprecated != pair[0].deprecated
    });
    (!conflict).then_some(sorted)
}

fn successor(
    repository: &str,
    name: &str,
    description: &str,
    index: &Map<String, Value>,
) -> Option<String> {
    let qualified = re!(
        r#"\b(?:use|migrate to|replaced by)\s+[`'"]?([a-z0-9._-]+/[a-z0-9._-]+)[`'"]?(?![a-z0-9._/-])"#,
        "i"
    );
    let mut names: IndexSet<String> = js::matches(qualified, description)
        .iter()
        .filter_map(|found| {
            let (repo, chart) = js::group(found, 1).split_once('/')?;
            (repo == repository).then(|| chart.to_owned())
        })
        .collect();
    let spoken = re!(
        r#"\b(?:use|migrate to|replaced by)\s+(?:the\s+)?[`'"]?([a-z0-9._-]+)[`'"]?\s+chart\b"#,
        "i"
    );
    for found in js::matches(spoken, description) {
        names.insert(js::group(&found, 1).to_owned());
    }
    names.retain(|target| {
        target != name
            && releases(index.get(target))
                .and_then(|releases| releases.first().map(|newest| newest.deprecated))
                == Some(false)
    });
    (names.len() == 1).then(|| names[0].clone())
}

/// One observation per selected chart of a publisher's `index.yaml`.
pub fn read_helm_index(repository: &str, selected: &[String], source: &str) -> Result<Vec<Value>> {
    let document = yaml(source)?;
    let entries = document["entries"]
        .as_object()
        .ok_or_else(|| Error::new("Missing entries in publisher index.yaml."))?;
    Ok(selected
        .iter()
        .map(|name| {
            let mut chart = json!({ "repository": repository, "name": name });
            let versions = releases(entries.get(name)).unwrap_or_default();
            let Some((latest, created)) = versions
                .first()
                .and_then(|latest| Some((latest, latest.created.as_ref()?)))
            else {
                chart["reason"] =
                    "No unambiguous newest chart entry with a creation timestamp".into();
                return chart;
            };
            chart["newest"] = json!({
                "version": latest.version,
                "deprecated": latest.deprecated,
                "created": created,
            });
            let flagged: Vec<&Release> = versions
                .iter()
                .filter(|release| release.deprecated)
                .collect();
            if flagged.is_empty() {
                return chart;
            }
            let reasons: IndexSet<Option<String>> = flagged
                .iter()
                .map(|release| {
                    let description = release.description.as_deref().unwrap_or_default();
                    successor(repository, name, description, entries)
                })
                .collect();
            chart["affected"] = if latest.deprecated {
                "all".into()
            } else {
                flagged
                    .iter()
                    .map(|release| release.version.split('+').next().unwrap_or_default())
                    .collect::<IndexSet<_>>()
                    .into_iter()
                    .collect::<Vec<_>>()
                    .into()
            };
            let only = (reasons.len() == 1).then(|| reasons[0].clone()).flatten();
            put(&mut chart, "successor", only);
            chart
        })
        .collect())
}

/// Only pass independently reviewed publisher URLs. Artifact Hub's repository field is discovery input.
pub fn collect_helm_evidence(
    selection: &Value,
    approved: &IndexMap<String, String>,
    context: &dyn Context,
) -> Value {
    let mut chart_names: IndexMap<&str, Vec<String>> = IndexMap::new();
    for chart in list(selection, "charts") {
        chart_names
            .entry(chart[0].as_str().unwrap_or_default())
            .or_default()
            .push(chart[1].as_str().unwrap_or_default().to_owned());
    }
    let mut indexes = Vec::new();
    let mut observations = Vec::new();
    for (repository, names) in chart_names {
        let discovered = selection["repositories"][repository].as_str();
        let approved = approved.get(repository).map(String::as_str);
        let reason = match approved {
            Some(publisher) if approved == discovered && publisher.starts_with("https://") => {
                let url = index_url(publisher);
                let options = FetchOptions {
                    redirect: Some(Redirect::SameOrigin),
                    ..FetchOptions::default()
                };
                let inspected = context
                    .fetch_text(&url, &options)
                    .and_then(|body| Ok((read_helm_index(repository, &names, &body)?, body)));
                match inspected {
                    Ok((observed, body)) => {
                        indexes.push(json!({
                            "repository": repository,
                            "url": url,
                            "sha256": recording::sha256(body.as_bytes()),
                        }));
                        observations.extend(observed);
                        continue;
                    }
                    Err(error) => format!("Publisher index could not be inspected: {}", error.0),
                }
            }
            _ if discovered.is_some_and(|url| url.starts_with("oci:")) => {
                "OCI publisher has no HTTP Helm index in the selection".to_owned()
            }
            _ => "Publisher index URL awaits verification".to_owned(),
        };
        observations.extend(
            names
                .iter()
                .map(|name| json!({ "repository": repository, "name": name, "reason": reason })),
        );
    }
    json!({
        "selectionDate": selection["checkedAt"],
        "indexes": indexes,
        "observations": observations,
    })
}

enum Input {
    /// The reviewed chart selection of the repository at this root.
    Selected(PathBuf),
    Collect {
        selection: Value,
        publishers: IndexMap<String, String>,
    },
    Evidence(Value),
}

pub struct HelmDeprecated {
    input: Input,
}

impl HelmDeprecated {
    pub fn selected(root: &Path) -> Self {
        Self {
            input: Input::Selected(root.to_owned()),
        }
    }

    pub fn collect(selection: Value, publishers: IndexMap<String, String>) -> Self {
        Self {
            input: Input::Collect {
                selection,
                publishers,
            },
        }
    }

    pub fn evidence(evidence: Value) -> Self {
        Self {
            input: Input::Evidence(evidence),
        }
    }
}

impl Importer for HelmDeprecated {
    fn id(&self) -> &str {
        "helm-deprecated"
    }
    fn ecosystem(&self) -> &str {
        "helm-charts"
    }
    fn provenance_method(&self) -> &str {
        "upstream"
    }
    fn description(&self) -> &str {
        "Chart deprecations explicitly flagged in Helm publisher indexes"
    }
    fn import(&self, context: &dyn Context) -> Result<Output> {
        let evidence = match &self.input {
            Input::Selected(root) => collect_helm_evidence(
                &read_json(&root.join(SELECTION_PATH))?,
                &approved_publishers(),
                context,
            ),
            Input::Collect {
                selection,
                publishers,
            } => collect_helm_evidence(selection, publishers, context),
            Input::Evidence(evidence) => evidence.clone(),
        };
        let urls: IndexMap<&str, &str> = list(&evidence, "indexes")
            .iter()
            .map(|index| (text(index, "repository"), text(index, "url")))
            .collect();
        let accessed = iso_date(context.now());
        let mut rules = Vec::new();
        let mut notes = Vec::new();
        for observation in list(&evidence, "observations") {
            let repository = text(observation, "repository");
            let name = text(observation, "name");
            let reason = text(observation, "reason");
            if !reason.is_empty() {
                notes.push(format!("{repository}/{name}: {reason}"));
            }
            let newest = &observation["newest"];
            let affected = &observation["affected"];
            let Some(url) = urls.get(repository).copied() else {
                continue;
            };
            if newest.is_null() || affected.is_null() {
                continue;
            }
            let latest = affected == "all";
            let versions = if latest {
                "*".to_owned()
            } else {
                let mut versions: Vec<&str> = list(observation, "affected")
                    .iter()
                    .filter_map(Value::as_str)
                    .collect();
                versions.sort_by(|a, b| compare(a, b));
                versions.join("|")
            };
            let title = if latest {
                "is deprecated"
            } else {
                "has deprecated versions"
            };
            let summary = if latest {
                format!(
                    "The publisher marks the newest chart version ({}) deprecated.",
                    text(newest, "version")
                )
            } else {
                "The publisher marks the listed older chart versions deprecated.".to_owned()
            };
            let mut rule = json!({
                "id": format!("kubernetes.helm-chart.{repository}.{name}.deprecated"),
                "ecosystem": "helm-charts",
                "purl": helm_chart_purl(repository, name),
                "vers": format!("vers:semver/{versions}"),
                "event": "deprecated",
                "severity": "medium",
                "confidence": "likely",
                "confidenceNote": "The publisher index records the affected chart versions.",
                "noDeadline": no_deadline(url, context.now()),
                "title": format!("{repository}/{name} Helm chart {title}"),
                "summary": summary,
                "sources": [
                    {
                        "title": format!("{repository} Helm chart index"),
                        "url": url,
                        "accessedAt": accessed,
                    },
                    {
                        "title": format!("{repository}/{name} on Artifact Hub"),
                        "url": format!("https://artifacthub.io/packages/helm/{repository}/{name}"),
                        "accessedAt": accessed,
                    },
                ],
            });
            let replacement = text(observation, "successor");
            if !replacement.is_empty() {
                rule["replacements"] = json!([{
                    "purl": helm_chart_purl(repository, replacement),
                    "kind": "alternative",
                    "name": format!("{repository}/{replacement}"),
                }]);
            }
            rules.push(rule);
        }
        Ok(drafted(rules, notes))
    }
}

/// The indexes a run reads from a directory of saved `<repository>.yaml` files.
struct Captured {
    now: DateTime<Utc>,
    files: IndexMap<String, PathBuf>,
}

impl Context for Captured {
    fn now(&self) -> DateTime<Utc> {
        self.now
    }
    fn fetch_text(&self, url: &str, _: &FetchOptions) -> Result<String> {
        let path = self
            .files
            .get(url)
            .ok_or_else(|| Error(format!("Missing locally captured index for {url}")))?;
        read_text(path)
    }
}

/// `helm-deprecated <selection> <recorded publisher index directory> <output>`.
pub fn evidence_main(arguments: &[String]) -> Result<()> {
    let [selection_file, directory, out] = arguments else {
        return Err(Error::new(
            "Usage: helm-deprecated <selection> <recorded publisher index directory> <output>",
        ));
    };
    let selection = read_json(Path::new(selection_file))?;
    let mut files: Vec<String> = std::fs::read_dir(directory)?
        .filter_map(|entry| entry.ok()?.file_name().into_string().ok())
        .filter(|file| file.ends_with(".yaml"))
        .collect();
    files.sort_by(|a, b| js::cmp(a, b));
    let mut approved = IndexMap::new();
    let mut urls = IndexMap::new();
    for file in files {
        let name = &file[..file.len() - ".yaml".len()];
        if let Some(source) = selection["repositories"][name].as_str() {
            approved.insert(name.to_owned(), source.to_owned());
            urls.insert(index_url(source), Path::new(directory).join(&file));
        }
    }
    let checked = text(&selection, "checkedAt");
    let now = checked
        .parse::<NaiveDate>()
        .ok()
        .and_then(|day| day.and_hms_opt(0, 0, 0))
        .map(|moment| moment.and_utc())
        .or_else(|| {
            DateTime::parse_from_rfc3339(checked)
                .ok()
                .map(|moment| moment.to_utc())
        })
        .ok_or_else(|| Error::new("Invalid selection date."))?;
    let report = collect_helm_evidence(&selection, &approved, &Captured { now, files: urls });
    output::write_file(Path::new(out), output::json_text(&report)?)?;
    Ok(())
}
