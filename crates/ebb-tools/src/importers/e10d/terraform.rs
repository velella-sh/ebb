//! `terraform-1.ts`, `terraform-2.ts`, `terraform-3.ts`, `terraform-schema.ts` and `terraform-schema-diff.ts`.

use super::super::{Context, FetchOptions, Importer, Output, Redirect, fetch_json, iso_date};
use super::{drafted, put, read_json, text, utf16_len};
use crate::js::{self, re};
use crate::{Error, Result, output};
use indexmap::{IndexMap, IndexSet};
use serde_json::{Map, Value, json};
use std::path::Path;
use velella_ebb::validate::js::locale_compare;
use velella_ebb::vers::semver::compare_strict_semver;

const RELEASES_PAGE: &str = "https://github.com/hashicorp/terraform/releases";
const SUPPORT_POLICY: &str = "https://support.hashicorp.com/hc/en-us/articles/360021185113";
/// Release lines HashiCorp supports at once: the newest and the one before it.
const SUPPORTED_LINES: usize = 2;
/// Safety bound on the probe for the newest 1.x line.
const MAXIMUM_MINOR: u64 = 200;

pub fn release_url(minor: u64) -> String {
    format!("https://api.github.com/repos/hashicorp/terraform/releases/tags/v1.{minor}.0")
}

struct LineRelease {
    minor: u64,
    date: String,
    url: String,
}

fn line_release(context: &dyn Context, minor: u64) -> Result<Option<LineRelease>> {
    let options = FetchOptions {
        accept: Some("application/vnd.github+json".to_owned()),
        redirect: Some(Redirect::SameOrigin),
        ..FetchOptions::default()
    };
    let payload = match fetch_json(context, &release_url(minor), &options) {
        Ok(payload) => payload,
        Err(error) if error.0.contains("HTTP 404") => return Ok(None),
        Err(error) => return Err(error),
    };
    let published = text(&payload, "published_at");
    if payload["tag_name"] != format!("v1.{minor}.0")
        || payload["draft"] == true
        || payload["prerelease"] == true
        || !js::test(re!(r"^\d{4}-\d{2}-\d{2}T"), published)
    {
        return Ok(None);
    }
    Ok(Some(LineRelease {
        minor,
        date: js::prefix(published, 10).to_owned(),
        url: payload["html_url"].as_str().map_or_else(
            || format!("{RELEASES_PAGE}/tag/v1.{minor}.0"),
            str::to_owned,
        ),
    }))
}

pub struct Cli;

impl Importer for Cli {
    fn id(&self) -> &str {
        "terraform-1"
    }
    fn ecosystem(&self) -> &str {
        "terraform"
    }
    fn description(&self) -> &str {
        "Terraform CLI release lines no longer within the two most recent, dated by the .0 releases on GitHub"
    }
    fn import(&self, context: &dyn Context) -> Result<Output> {
        let mut releases = Vec::new();
        for minor in 0..=MAXIMUM_MINOR {
            let Some(release) = line_release(context, minor)? else {
                break;
            };
            releases.push(release);
        }
        let mut rules = Vec::new();
        let mut notes = Vec::new();
        let today = iso_date(context.now());
        let replacement = releases
            .get(releases.len().saturating_sub(SUPPORTED_LINES))
            .map(|first| format!("Terraform 1.{} or later", first.minor));
        for (index, release) in releases.iter().enumerate() {
            let Some(successor) = releases.get(index + SUPPORTED_LINES) else {
                continue;
            };
            let (minor, next, date) = (release.minor, successor.minor, &successor.date);
            if *date > today {
                notes.push(format!(
                    "Skipped Terraform 1.{minor}: its end of support ({date}) is in the future."
                ));
                continue;
            }
            let mut rule = json!({
                "id": format!("terraform.cli.end-of-support-1.{minor}"),
                "ecosystem": "terraform",
                "purl": "pkg:generic/terraform",
                "vers": format!("vers:semver/>=1.{minor}.0|<1.{}.0", minor + 1),
                "event": "end-of-support",
                "title": format!("Terraform CLI 1.{minor} is no longer a supported release line"),
                "summary": format!("HashiCorp supports the two most recent Terraform release lines. Terraform 1.{minor} (first released {}) stopped being one of them when Terraform 1.{next} was released on {date}.", release.date),
                "severity": "medium",
                "deadline": date,
                "sources": [
                    { "title": format!("hashicorp/terraform release v1.{next}.0"), "url": successor.url },
                    { "title": format!("hashicorp/terraform release v1.{minor}.0"), "url": release.url },
                    { "title": "HashiCorp Terraform support policy", "url": SUPPORT_POLICY },
                ],
            });
            put(&mut rule, "replacement", replacement.clone());
            rules.push(rule);
        }
        notes.push(match releases.last() {
            None => "No Terraform 1.x release found.".to_owned(),
            Some(last) => format!(
                "Newest release line found: 1.{}. Lines inside the support window are not drafted.",
                last.minor
            ),
        });
        Ok(drafted(rules, notes))
    }
}

/// Provider, title and path of each major-version upgrade guide.
const PROVIDER_GUIDES: [(&str, &str, &str); 3] = [
    (
        "aws",
        "Terraform AWS Provider Version 6 Upgrade Guide",
        "terraform-provider-aws/main/website/docs/guides/version-6-upgrade.html.markdown",
    ),
    (
        "azurerm",
        "Terraform AzureRM Provider Version 4.0 Upgrade Guide",
        "terraform-provider-azurerm/main/website/docs/guides/4.0-upgrade-guide.html.markdown",
    ),
    (
        "google",
        "Terraform Google Provider Version 6.0.0 Upgrade Guide",
        "terraform-provider-google/main/website/docs/guides/version_6_upgrade.html.markdown",
    ),
];
const MAXIMUM_GUIDE_BYTES: usize = 512 * 1024;

fn lines(text: &str) -> impl Iterator<Item = &str> {
    text.split('\n')
        .map(|line| line.strip_suffix('\r').unwrap_or(line))
}

/// Lines of a guide that state a dated lifecycle event, trimmed for a note.
pub fn dated_statements(text: &str) -> Vec<String> {
    let lifecycle = re!(
        r"\b(discontinu\w*|end(?:s|ing)?(?:[- ]of)?[- ](?:support|life)|retire\w*|sunset\w*|shut(?:s|ting)? down)\b",
        "i"
    );
    let full_date = re!(
        r"\b(?:January|February|March|April|May|June|July|August|September|October|November|December) \d{1,2}, \d{4}\b"
    );
    lines(text)
        .filter(|line| {
            utf16_len(line) <= 2000 && js::test(lifecycle, line) && js::test(full_date, line)
        })
        .map(|line| {
            let plain = js::replace_all(re!(r"\[([^\]]*)\]\([^)]*\)"), line, |found| {
                js::group(found, 1).to_owned()
            })
            .replace(['*', '`'], "");
            let plain = js::squash_space(&plain);
            let plain = js::trim(&plain);
            if utf16_len(plain) > 200 {
                format!("{}...", js::prefix(plain, 197))
            } else {
                plain.to_owned()
            }
        })
        .collect()
}

struct Section {
    depth: usize,
    slug: String,
    kind: Option<&'static str>,
    name: Option<String>,
    attribute: Option<String>,
}

/// Explicit, single-target replacement directives within their named Markdown section.
pub fn guide_replacements(text: &str, provider: &str, source: &str) -> Vec<Value> {
    let mut sections: Vec<Section> = Vec::new();
    let mut result: IndexMap<String, Option<Value>> = IndexMap::new();
    let mut fence: Option<char> = None;
    let prefix = format!("{provider}_");
    for line in lines(text) {
        let delimiter = js::first(re!(r"^ {0,3}(`{3,}|~{3,})"), line)
            .and_then(|found| js::group(&found, 1).chars().next());
        if let Some(delimiter) = delimiter
            && fence.is_none_or(|open| open == delimiter)
        {
            fence = if fence.is_some() {
                None
            } else {
                Some(delimiter)
            };
            continue;
        }
        if fence.is_some() {
            continue;
        }
        if let Some(heading) = js::first(re!(r"^ {0,3}(#{2,6})\s+(.+)$"), line) {
            let depth = js::group(&heading, 1).len();
            while sections
                .last()
                .is_some_and(|section| section.depth >= depth)
            {
                sections.pop();
            }
            let title = js::group(&heading, 2);
            let slug = title
                .to_lowercase()
                .chars()
                .filter(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || "_ -".contains(*c))
                .collect::<String>();
            let slug = js::replace_all(re!(" +"), &slug, |_| "-".to_owned());
            let capture = |pattern, index| {
                js::first(pattern, title).map(|found| js::group(&found, index).to_owned())
            };
            let attribute = capture(re!(r"^`([a-z0-9_]+)` (?:Attribute|Argument)\b", "i"), 1);
            let explicit = js::first(
                re!(r"^(resource|data source):\s*`?([a-z0-9_]+)", "i"),
                title,
            );
            let group = capture(
                re!(r"^(?:removed|deprecated) (resources|data sources)\b", "i"),
                1,
            );
            let containing = sections.iter().rev().find(|section| section.kind.is_some());
            let bare = capture(re!(r"^`([a-z0-9_]+)`$"), 1);
            let kind_text = explicit
                .as_ref()
                .map(|found| js::group(found, 1).to_owned())
                .or(group);
            let kind = match kind_text {
                Some(kind) if kind.to_lowercase().starts_with("data") => Some("data-source"),
                Some(_) => Some("resource"),
                None => containing.and_then(|section| section.kind),
            };
            let named = explicit
                .as_ref()
                .map(|found| js::group(found, 2).to_owned())
                .or(bare);
            let name = match named {
                Some(named) if named.starts_with(&prefix) => Some(named),
                _ if attribute.is_some() => containing.and_then(|section| section.name.clone()),
                _ => None,
            };
            sections.push(Section {
                depth,
                slug,
                kind,
                name,
                attribute,
            });
            continue;
        }
        let Some(section) = sections.last() else {
            continue;
        };
        let (Some(kind), Some(name)) = (section.kind, &section.name) else {
            continue;
        };
        let directive = re!(
            r"\bUse (?:the )?`([a-z0-9_]+)`(?: (?:resource|data source|argument|attribute|field))? instead\b|\b(?:superseded by|removed in favour of) (?:the )?`([a-z0-9_]+)`(?= (?:resource|data source|argument|attribute|field|and has been removed)\b|[.!])",
            "i"
        );
        let Some(target) = js::first(directive, line)
            .and_then(|found| found.get(1).or_else(|| found.get(2)))
            .map(|found| found.as_str().to_owned())
        else {
            continue;
        };
        if (section.attribute.is_none() && !target.starts_with(&prefix))
            || target == *section.attribute.as_ref().unwrap_or(name)
        {
            continue;
        }
        let mut item = json!({ "kind": kind, "name": name });
        put(&mut item, "attribute", section.attribute.clone());
        item["replacement"] = json!(target);
        item["source"] = json!(format!("{source}#{}", section.slug));
        let key = format!(
            "{kind}/{name}/{}",
            section.attribute.as_deref().unwrap_or_default()
        );
        match result.get_mut(&key) {
            None => {
                result.insert(key, Some(item));
            }
            Some(existing) => {
                if existing.as_ref().is_none_or(|e| e["replacement"] != target) {
                    *existing = None;
                }
            }
        }
    }
    result.into_values().flatten().collect()
}

pub struct ProviderGuides;

impl Importer for ProviderGuides {
    fn id(&self) -> &str {
        "terraform-2"
    }
    fn ecosystem(&self) -> &str {
        "terraform"
    }
    fn description(&self) -> &str {
        "Dated lifecycle statements in the major upgrade guides of the aws, azurerm, and google providers"
    }
    fn import(&self, context: &dyn Context) -> Result<Output> {
        let mut notes = Vec::new();
        for (provider, title, path) in PROVIDER_GUIDES {
            let url = format!("https://raw.githubusercontent.com/hashicorp/{path}");
            let body = context.fetch_text(&url, &FetchOptions::default())?;
            if utf16_len(&body) > MAXIMUM_GUIDE_BYTES {
                return Err(Error(format!(
                    "GET {url} returned more than {MAXIMUM_GUIDE_BYTES} bytes."
                )));
            }
            let page = format!(
                "https://github.com/hashicorp/{}",
                path.replacen("/main/", "/blob/main/", 1)
            );
            let replacements = guide_replacements(&body, provider, &page);
            let statements = dated_statements(&body);
            notes.push(if statements.is_empty() {
                format!("{provider}: {title} has no dated lifecycle statement.")
            } else {
                format!(
                    "{provider}: {title} states {} dated lifecycle event(s) for services or resources, none for a provider version.",
                    statements.len()
                )
            });
            for statement in statements {
                notes.push(format!("  {provider}: {statement}"));
            }
            for item in replacements {
                let attribute = item["attribute"]
                    .as_str()
                    .map(|attribute| format!(".{attribute}"))
                    .unwrap_or_default();
                notes.push(format!(
                    "  {} {}{attribute} → {} ({})",
                    text(&item, "kind"),
                    text(&item, "name"),
                    text(&item, "replacement"),
                    text(&item, "source"),
                ));
            }
        }
        Ok(drafted(Vec::new(), notes))
    }
}

pub const PROVIDER_NAMES: [&str; 3] = ["aws", "azurerm", "google"];
const BLOCK_KINDS: [&str; 2] = ["resource_schemas", "data_source_schemas"];

pub fn block_purl(provider: &str, kind: &str, name: &str, attribute: Option<&str>) -> String {
    let block = if kind == "resource_schemas" {
        "resource"
    } else {
        "data-source"
    };
    let (marker, suffix) =
        attribute.map_or(("", String::new()), |a| ("-attribute", format!(".{a}")));
    format!("pkg:generic/hashicorp/terraform-provider-{provider}/{block}{marker}/{name}{suffix}")
}

fn source(
    title: &str,
    provider: &str,
    revision: &str,
    path: &str,
    archived_at: &str,
    section: Option<&str>,
) -> Value {
    let repository = format!("hashicorp/terraform-provider-{provider}");
    let section = section.map(|s| format!("#{s}")).unwrap_or_default();
    json!({
        "title": title,
        "url": format!("https://github.com/{repository}/blob/{revision}/{path}{section}"),
        "archiveUrl": format!("https://raw.githubusercontent.com/{repository}/{revision}/{path}"),
        "archivedAt": archived_at,
    })
}

struct Evidence {
    provider: &'static str,
    kind: &'static str,
    name: &'static str,
    attribute: Option<&'static str>,
    event: &'static str,
    since: &'static str,
    deadline: &'static str,
    replacement: &'static str,
    sources: Vec<Value>,
}

const AWS4: &str = "7a0664683357fe4a515dc90fa48ec7751ab69cd9";
const AWS6: &str = "887f72b40b1d74adbb77b5fc7cf70acd2058064a";

fn evidence() -> Vec<Evidence> {
    let mut rows: Vec<Evidence> = BLOCK_KINDS
        .iter()
        .map(|kind| {
            let resource = *kind == "resource_schemas";
            let (letter, anchor) = if resource {
                ("r", "resource")
            } else {
                ("d", "data-source")
            };
            Evidence {
                provider: "aws",
                kind,
                name: "aws_s3_bucket_object",
                attribute: None,
                event: "deprecated",
                since: "4.0.0",
                deadline: "2022-02-10",
                replacement: "aws_s3_object",
                sources: vec![
                    source(
                        "AWS S3 object documentation",
                        "aws",
                        AWS4,
                        &format!("website/docs/{letter}/s3_bucket_object.html.markdown"),
                        "2022-02-10",
                        None,
                    ),
                    source(
                        "AWS v4 upgrade guide",
                        "aws",
                        AWS4,
                        "website/docs/guides/version-4-upgrade.html.md",
                        "2022-02-10",
                        Some(&format!("{anchor}-aws_s3_bucket_object")),
                    ),
                ],
            }
        })
        .collect();
    rows.push(Evidence {
        provider: "aws",
        kind: "resource_schemas",
        name: "aws_api_gateway_deployment",
        attribute: Some("invoke_url"),
        event: "removed",
        since: "6.0.0",
        deadline: "2025-06-18",
        replacement: "aws_api_gateway_stage",
        sources: vec![
            source(
                "AWS v6 release changelog",
                "aws",
                AWS6,
                "CHANGELOG.md",
                "2025-06-18",
                None,
            ),
            source(
                "AWS v6 upgrade guide",
                "aws",
                AWS6,
                "website/docs/guides/version-6-upgrade.html.markdown",
                "2025-06-18",
                Some("resource-aws_api_gateway_deployment"),
            ),
        ],
    });
    rows.push(Evidence {
        provider: "azurerm",
        kind: "resource_schemas",
        name: "azurerm_graph_account",
        attribute: None,
        event: "removed",
        since: "4.0.0",
        deadline: "2024-08-22",
        replacement: "azurerm_graph_services_account",
        sources: vec![
            source(
                "AzureRM v3 Graph Account documentation",
                "azurerm",
                "42a67742eb980e14eeab4ca0ed98d5c38c0fe414",
                "website/docs/r/graph_account.html.markdown",
                "2025-02-28",
                None,
            ),
            source(
                "AzureRM v4 upgrade guide",
                "azurerm",
                "83622ed3ea75ef9dbbe6faf34b33473b21f10cca",
                "website/docs/guides/4.0-upgrade-guide.html.markdown",
                "2024-08-22",
                Some("azurerm_graph_account"),
            ),
        ],
    });
    rows.push(Evidence {
        provider: "google",
        kind: "resource_schemas",
        name: "google_beyondcorp_application",
        attribute: None,
        event: "removed",
        since: "7.0.0",
        deadline: "2025-08-26",
        replacement: "google_beyondcorp_security_gateway_application",
        sources: vec![
            source(
                "Google v6 BeyondCorp Application documentation",
                "google",
                "956f510990a78614a06730c34e93779171c5e8f7",
                "website/docs/r/beyondcorp_application.html.markdown",
                "2025-09-19",
                None,
            ),
            source(
                "Google v7 upgrade guide",
                "google",
                "77b58540aa711f6b49a5d8b39fa3b25111b037cf",
                "website/docs/guides/version_7_upgrade.html.markdown",
                "2025-08-25",
                Some("resource-google_beyondcorp_application-is-now-removed"),
            ),
        ],
    });
    rows
}

fn semver_order(left: &str, right: &str) -> std::cmp::Ordering {
    compare_strict_semver(left, right).unwrap_or(0).cmp(&0)
}

fn of_provider<'a>(snapshots: &'a [Value], provider: &str) -> Vec<&'a Value> {
    let mut found: Vec<&Value> = snapshots
        .iter()
        .filter(|snapshot| snapshot["provider"] == provider)
        .collect();
    found.sort_by(|a, b| semver_order(text(a, "version"), text(b, "version")));
    found
}

/// The importer of exact provider component ranges, over captured schema snapshots.
pub struct Schema {
    pub snapshots: Vec<Value>,
}

impl Importer for Schema {
    fn id(&self) -> &str {
        "terraform-3"
    }
    fn ecosystem(&self) -> &str {
        "terraform"
    }
    fn description(&self) -> &str {
        "Draft exact provider component ranges from captured schemas and pinned migration evidence"
    }
    fn import(&self, context: &dyn Context) -> Result<Output> {
        if self.snapshots.is_empty() {
            return Err(Error::new(
                "terraform-3 needs captured provider schemas; use --terraform-snapshots.",
            ));
        }
        let today = iso_date(context.now());
        let mut rules = Vec::new();
        let mut notes = Vec::new();
        for row in evidence() {
            let Evidence {
                provider,
                kind,
                name,
                attribute,
                event,
                since,
                deadline,
                replacement,
                ..
            } = row;
            let observations: Vec<&Value> = of_provider(&self.snapshots, provider)
                .into_iter()
                .filter(|snapshot| semver_order(text(snapshot, "version"), since).is_ge())
                .collect();
            let supports = observations.iter().all(|snapshot| {
                let block = snapshot[kind].get(name);
                match (event, attribute) {
                    ("deprecated", _) => block.is_some_and(|b| b["deprecated"] == true),
                    (_, Some(attribute)) => {
                        block.is_some_and(|b| b["attributes"].get(attribute).is_none())
                    }
                    _ => block.is_none(),
                }
            });
            let purl = block_purl(provider, kind, name, attribute);
            let latest = observations.last().map(|s| text(s, "version"));
            let Some(latest) = latest.filter(|_| supports) else {
                notes.push(format!(
                    "{purl}: the captured schemas do not corroborate the pinned statement."
                ));
                continue;
            };
            let label = attribute.map_or_else(|| name.to_owned(), |a| format!("{name}.{a}"));
            let component = match attribute {
                Some(_) => "attribute",
                None if kind == "resource_schemas" => "resource",
                None => "data-source",
            };
            let vers = if since == latest {
                format!("vers:semver/{since}")
            } else {
                format!("vers:semver/>={since}|<={latest}")
            };
            let mut sources = row.sources;
            for entry in &mut sources {
                entry["accessedAt"] = json!(today);
            }
            let what = if event == "removed" {
                "removal"
            } else {
                "deprecation"
            };
            rules.push(json!({
                "id": format!("terraform.provider.{provider}.{component}.{}.{event}", label.replace('_', "-")),
                "ecosystem": "terraform",
                "purl": purl,
                "vers": vers,
                "event": event,
                "title": format!("{label} was {event} in Terraform {provider} {since}"),
                "summary": format!("HashiCorp's Terraform {provider} documentation records this {what} starting at provider version {since}. The range ends at the newest corroborating provider schema."),
                "severity": if event == "removed" { "high" } else { "medium" },
                "deadline": deadline,
                "replacements": [
                    { "purl": block_purl(provider, kind, replacement, None), "name": replacement, "kind": "successor" },
                ],
                "sources": sources,
                "confidence": "likely",
                "confidenceNote": "Release and schema evidence are available. Verification of the affected bounds is pending.",
            }));
        }
        Ok(drafted(rules, notes))
    }
}

/// The deprecation flag of a block or attribute, with its description.
fn flag(value: &Value) -> Map<String, Value> {
    let mut out = Map::new();
    if value["deprecated"] == true {
        out.insert("deprecated".to_owned(), json!(true));
        if let Some(description) = value["description"].as_str().filter(|d| !d.is_empty()) {
            out.insert("description".to_owned(), json!(description));
        }
    }
    out
}

fn record_attributes(attributes: &Value, prefix: &str, result: &mut IndexMap<String, Value>) {
    for (name, attribute) in attributes.as_object().into_iter().flatten() {
        let path = format!("{prefix}{name}");
        result.insert(path.clone(), Value::Object(flag(attribute)));
        record_attributes(
            &attribute["nested_type"]["attributes"],
            &format!("{path}."),
            result,
        );
    }
}

fn collect_attributes(block: &Value, prefix: &str, result: &mut IndexMap<String, Value>) {
    record_attributes(&block["attributes"], prefix, result);
    for (name, child) in block["block_types"].as_object().into_iter().flatten() {
        collect_attributes(&child["block"], &format!("{prefix}{name}."), result);
    }
}

fn trim_blocks(schemas: &Map<String, Value>) -> Value {
    let mut names: Vec<&String> = schemas.keys().collect();
    names.sort_by(|a, b| locale_compare(a, b));
    let blocks = names.into_iter().map(|name| {
        let block = &schemas[name]["block"];
        let mut attributes = IndexMap::new();
        collect_attributes(block, "", &mut attributes);
        attributes.sort_by(|a, _, b, _| js::cmp(a, b));
        let mut trimmed = flag(block);
        trimmed.insert(
            "attributes".to_owned(),
            Value::Object(attributes.into_iter().collect()),
        );
        (name.clone(), Value::Object(trimmed))
    });
    Value::Object(blocks.collect())
}

/// The lifecycle flags of one provider's `terraform providers schema -json` output.
pub fn trim_schema(input: &Value, provider: &str, version: &str, sha256: &str) -> Result<Value> {
    let schema = &input["provider_schemas"][format!("registry.terraform.io/hashicorp/{provider}")];
    let (true, Some(resources), Some(data)) = (
        text(input, "format_version").starts_with("1."),
        schema["resource_schemas"].as_object(),
        schema["data_source_schemas"].as_object(),
    ) else {
        return Err(Error(format!(
            "Missing HashiCorp {provider} resource/data source schemas or unsupported schema format"
        )));
    };
    if !js::test(re!(r"^\d+\.\d+\.\d+$"), version) || !js::test(re!(r"^[0-9a-f]{64}$"), sha256) {
        return Err(Error::new(
            "Expected a stable version and the provider package SHA-256",
        ));
    }
    Ok(json!({
        "provider": provider,
        "version": version,
        "sha256": sha256,
        "resource_schemas": trim_blocks(resources),
        "data_source_schemas": trim_blocks(data),
    }))
}

pub fn read_provider_snapshots(directory: &Path) -> Result<Vec<Value>> {
    let mut files = Vec::new();
    for entry in std::fs::read_dir(directory)? {
        let path = entry?.path();
        if path.to_string_lossy().ends_with(".json") {
            files.push(path);
        }
    }
    files.sort();
    if files.is_empty() {
        return Err(Error::new("No Terraform schema snapshots found"));
    }
    files.iter().map(|file| read_json(file)).collect()
}

/// `terraform-schema <provider> <version> <package sha256> <source.json> <output.json>`
pub fn schema_main(arguments: &[String]) -> Result<()> {
    let usage = || {
        Error::new(
            "Usage: terraform-schema <provider> <version> <package sha256> <source.json> <output.json>",
        )
    };
    let [provider, version, sha256, input, out, ..] = arguments else {
        return Err(usage());
    };
    if !PROVIDER_NAMES.contains(&provider.as_str()) {
        return Err(usage());
    }
    let trimmed = trim_schema(&read_json(Path::new(input))?, provider, version, sha256)?;
    output::write_file(Path::new(out), serde_json::to_string(&trimmed)? + "\n")
}

fn finding(
    snapshot: &Value,
    kind: &str,
    name: &str,
    event: &str,
    details: &[(&str, Option<&str>)],
) -> Value {
    let (provider, version) = (text(snapshot, "provider"), text(snapshot, "version"));
    let kind_path = if kind == "resource_schemas" {
        "resources"
    } else {
        "data-sources"
    };
    let short = name.strip_prefix(&format!("{provider}_")).unwrap_or(name);
    let source = if event == "removed" {
        format!(
            "https://github.com/hashicorp/terraform-provider-{provider}/releases/tag/v{version}"
        )
    } else {
        format!(
            "https://registry.terraform.io/providers/hashicorp/{provider}/{version}/docs/{kind_path}/{short}"
        )
    };
    let mut out = json!({
        "provider": provider, "kind": kind, "name": name, "event": event, "version": version,
    });
    for (key, value) in details {
        put(&mut out, key, value.filter(|v| !v.is_empty()));
    }
    out["source"] = json!(source);
    out
}

/// First deprecation flags, and what each next major removed, across the snapshots.
pub fn schema_findings(snapshots: &[Value]) -> Result<Vec<Value>> {
    let mut findings = Vec::new();
    for provider in PROVIDER_NAMES {
        let ordered = of_provider(snapshots, provider);
        let versions: IndexSet<&str> = ordered.iter().map(|s| text(s, "version")).collect();
        if versions.len() != ordered.len() {
            return Err(Error(format!(
                "Duplicate Terraform schema snapshot for {provider}"
            )));
        }
        let mut first_deprecations = IndexSet::new();
        for (index, snapshot) in ordered.iter().enumerate() {
            let previous = index.checked_sub(1).map(|i| ordered[i]);
            let version = text(snapshot, "version");
            let major = |v: &str| v.split('.').next().and_then(|m| m.parse::<u64>().ok());
            let next_major = previous.is_some_and(|previous| {
                js::test(re!(r"^\d+\.0\.0$"), version)
                    && major(version) == major(text(previous, "version")).map(|m| m + 1)
            });
            for kind in BLOCK_KINDS {
                for (name, block) in snapshot[kind].as_object().into_iter().flatten() {
                    let mut deprecated = |description: &Value, attribute: Option<&str>| {
                        let key = format!("{kind}/{name}/{}", attribute.unwrap_or_default());
                        if !first_deprecations.insert(key) {
                            return;
                        }
                        // A prior schema only bounds the onset when it actually contains the item.
                        let older = previous.and_then(|p| p[kind].get(name)).and_then(|block| {
                            match attribute {
                                Some(attribute) => block["attributes"].get(attribute),
                                None => Some(block),
                            }
                        });
                        let previous_version = older
                            .and(previous)
                            .map(|previous| text(previous, "version"));
                        findings.push(finding(
                            snapshot,
                            kind,
                            name,
                            "deprecated",
                            &[
                                ("attribute", attribute),
                                ("description", description.as_str()),
                                ("previousVersion", previous_version),
                            ],
                        ));
                    };
                    if block["deprecated"] == true {
                        deprecated(&block["description"], None);
                    }
                    for (attribute, info) in block["attributes"].as_object().into_iter().flatten() {
                        if info["deprecated"] == true {
                            deprecated(&info["description"], Some(attribute));
                        }
                    }
                }
                let Some(previous) = previous.filter(|_| next_major) else {
                    continue;
                };
                let before = Some(text(previous, "version"));
                for (name, block) in previous[kind].as_object().into_iter().flatten() {
                    let Some(current) = snapshot[kind].get(name) else {
                        let details = [("previousVersion", before)];
                        findings.push(finding(snapshot, kind, name, "removed", &details));
                        continue;
                    };
                    for attribute in list_keys(&block["attributes"]) {
                        if current["attributes"].get(attribute).is_none() {
                            let details =
                                [("previousVersion", before), ("attribute", Some(attribute))];
                            findings.push(finding(snapshot, kind, name, "removed", &details));
                        }
                    }
                }
            }
        }
    }
    Ok(findings)
}

fn list_keys(value: &Value) -> impl Iterator<Item = &str> {
    value
        .as_object()
        .into_iter()
        .flatten()
        .map(|(k, _)| k.as_str())
}
