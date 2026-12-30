//! Ported from `tools/release/data-changelog.ts`: `DATA-CHANGELOG.md` and its Atom feed from data diffs.

use crate::js::{self, re};
use crate::{Error, Result};
use chrono::{SecondsFormat, Utc};
use serde_json::Value;
use std::path::Path;
use velella_ebb::diff::{DiffOptions, diff};
use velella_ebb::validate::js::encode_uri_component;

const BASE_URL: &str = "https://velella.sh/ebb/api/v1";

#[derive(Clone, Debug, Default)]
pub struct ChangelogFormatOptions<'a> {
    pub version: &'a str,
    pub date: Option<&'a str>,
    pub pull_request: Option<&'a str>,
    pub contributor: Option<&'a str>,
    pub base_url: Option<&'a str>,
}

#[derive(Clone, Debug, serde::Deserialize)]
pub struct ChangelogRelease {
    pub version: String,
    pub date: String,
    pub summary: String,
    pub content: String,
    #[serde(default)]
    pub author: Option<String>,
}

#[derive(Clone, Debug, Default, serde::Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct AtomFeedOptions {
    pub title: Option<String>,
    pub subtitle: Option<String>,
    pub feed_url: Option<String>,
    pub site_url: Option<String>,
    pub updated: Option<String>,
    pub author: Option<String>,
}

fn text<'a>(value: &'a Value, key: &str) -> &'a str {
    value[key].as_str().unwrap_or_default()
}

fn list<'a>(value: &'a Value, key: &str) -> &'a [Value] {
    value[key].as_array().map_or(&[], Vec::as_slice)
}

fn escape_xml(value: &str) -> String {
    value
        .replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
        .replace('"', "&quot;")
        .replace('\'', "&apos;")
}

fn contributor<'a>(rule: &'a Value, fallback: Option<&'a str>) -> &'a str {
    rule["provenance"]["reviewer"]
        .as_str()
        .filter(|r| !r.is_empty())
        .or(fallback.filter(|f| !f.is_empty()))
        .unwrap_or("arminazimi")
}

fn pull_markdown(pull: Option<&str>) -> String {
    match pull.filter(|p| !p.is_empty()) {
        None => String::new(),
        Some(pull) => {
            let number = pull.strip_prefix('#').unwrap_or(pull);
            format!(" in [#{number}](https://github.com/velella-sh/ebb/pull/{number})")
        }
    }
}

/// A Markdown link from a rule id to its API document.
pub fn rule_link(rule_id: &str, base_url: Option<&str>) -> String {
    let base = base_url.unwrap_or(BASE_URL);
    format!(
        "[`{rule_id}`]({base}/rules/{}.json)",
        encode_uri_component(rule_id)
    )
}

/// Turns the bare rule ids of changelog lines into links.
pub fn link_rule_ids_in_markdown(content: &str, base_url: Option<&str>) -> String {
    let linked = js::replace_all(
        re!(r"(- \*\*(?:Added|Changed|Removed)\*\*\s+)`([a-zA-Z0-9_.-]+)`(?!\()"),
        content,
        |found| {
            format!(
                "{}{}",
                js::group(found, 1),
                rule_link(js::group(found, 2), base_url)
            )
        },
    );
    js::replace_all(
        re!(r"(- \*\*Renamed\*\*\s+)`([a-zA-Z0-9_.-]+)`\s+→\s+`([a-zA-Z0-9_.-]+)`"),
        &linked,
        |found| {
            format!(
                "{}{} → {}",
                js::group(found, 1),
                rule_link(js::group(found, 2), base_url),
                rule_link(js::group(found, 3), base_url)
            )
        },
    )
}

fn today() -> String {
    Utc::now().format("%Y-%m-%d").to_string()
}

/// The Markdown section of one release, from a data diff.
pub fn format_changelog_section(result: &Value, options: &ChangelogFormatOptions) -> String {
    let date = options.date.map_or_else(today, str::to_owned);
    let link = |id: &str| rule_link(id, options.base_url);
    let pull = pull_markdown(options.pull_request);
    let summary = &result["summary"];
    let mut lines = vec![
        format!("## [{}] - {date}\n", options.version),
        "### Summary".to_owned(),
    ];
    let plural = |count: &Value| if *count == 1 { "" } else { "s" };
    for (label, key) in [
        ("Added", "added"),
        ("Changed", "changed"),
        ("Removed", "removed"),
        ("Renamed", "renamed"),
    ] {
        let count = &summary[key];
        if key != "renamed" || count.as_u64().unwrap_or(0) > 0 {
            lines.push(format!("- **{label}:** {count} rule{}", plural(count)));
        }
    }
    lines.push(format!(
        "- **Total Active:** {} rules\n",
        summary["totalTo"]
    ));

    let by_ecosystem = summary["byEcosystem"].as_object();
    let mut ecosystems: Vec<&String> = by_ecosystem.into_iter().flat_map(|m| m.keys()).collect();
    ecosystems.sort_by(|a, b| js::cmp(a, b));
    for ecosystem in ecosystems {
        let counts = &summary["byEcosystem"][ecosystem];
        if ["added", "changed", "removed", "renamed"]
            .iter()
            .all(|key| counts[*key] == 0)
        {
            continue;
        }
        lines.push(format!("### {ecosystem}"));
        let own = |key: &str| {
            list(result, key)
                .iter()
                .filter(move |e| text(e, "ecosystem") == ecosystem)
        };
        for rule in own("added") {
            let credit = contributor(rule, options.contributor);
            let deadline = match text(rule, "deadline") {
                "" => String::new(),
                day => format!(", deadline: {day}"),
            };
            lines.push(format!(
                "- **Added** {} (`{}`): {} ({}, vers: `{}`{deadline}) by @{credit}{pull}",
                link(text(rule, "id")),
                text(rule, "purl"),
                text(rule, "title"),
                text(rule, "event"),
                text(rule, "vers")
            ));
        }
        for change in own("changed") {
            let credit = contributor(&change["toRule"], options.contributor);
            let changes: Vec<String> = list(change, "changes")
                .iter()
                .map(|c| {
                    c["description"]
                        .as_str()
                        .map_or_else(|| format!("{} updated", text(c, "field")), str::to_owned)
                })
                .collect();
            lines.push(format!(
                "- **Changed** {} (`{}`): {} — {} by @{credit}{pull}",
                link(text(change, "id")),
                text(change, "purl"),
                text(change, "title"),
                changes.join("; ")
            ));
        }
        for rename in own("renamed") {
            let credit = contributor(&rename["toRule"], options.contributor);
            lines.push(format!(
                "- **Renamed** {} → {} (`{}`) by @{credit}{pull}",
                link(text(rename, "fromId")),
                link(text(rename, "toId")),
                text(rename, "purl")
            ));
        }
        for rule in own("removed") {
            let credit = contributor(rule, options.contributor);
            lines.push(format!(
                "- **Removed** {} (`{}`): {} by @{credit}{pull}",
                link(text(rule, "id")),
                text(rule, "purl"),
                text(rule, "title")
            ));
        }
        lines.push(String::new());
    }
    lines.join("\n").trim_end_matches(js::is_space).to_owned()
}

/// The Atom feed of a list of releases.
pub fn generate_atom_feed(releases: &[ChangelogRelease], options: &AtomFeedOptions) -> String {
    let or = |value: &Option<String>, fallback: &str| {
        value.clone().unwrap_or_else(|| fallback.to_owned())
    };
    let title = or(&options.title, "Ebb Lifecycle Data Changelog");
    let subtitle = or(
        &options.subtitle,
        "Track additions, updates, deprecations and removals in the Ebb lifecycle dataset.",
    );
    let feed_url = or(
        &options.feed_url,
        "https://velella.sh/ebb/data-changelog.atom",
    );
    let site_url = or(&options.site_url, "https://velella.sh/ebb/data-changelog/");
    let updated = options.updated.clone().unwrap_or_else(|| {
        releases.first().filter(|r| !r.date.is_empty()).map_or_else(
            || Utc::now().to_rfc3339_opts(SecondsFormat::Millis, true),
            |r| format!("{}T00:00:00Z", r.date),
        )
    });
    let author = or(&options.author, "Ebb Maintainers");
    let entries: Vec<String> = releases
        .iter()
        .map(|release| {
            let ChangelogRelease {
                version,
                date,
                summary,
                content,
                ..
            } = release;
            let entry_id = format!("tag:velella.sh,{date}:ebb:data-release:{version}");
            let dated = js::test(re!(r"^\d{4}\.\d{2}\.\d{2}(?:\.\d+)?$"), version);
            let prefix = if dated { "data-v" } else { "v" };
            let entry_url =
                format!("https://github.com/velella-sh/ebb/releases/tag/{prefix}{version}");
            format!(
                "  <entry>
    <title>Ebb Lifecycle Data {} ({})</title>
    <link href=\"{}\" rel=\"alternate\" type=\"text/html\"/>
    <id>{}</id>
    <updated>{}</updated>
    <summary type=\"text\">{}</summary>
    <content type=\"html\"><![CDATA[{content}]]></content>
    <author>
      <name>{}</name>
    </author>
  </entry>",
                escape_xml(version),
                escape_xml(date),
                escape_xml(&entry_url),
                escape_xml(&entry_id),
                escape_xml(&format!("{date}T00:00:00Z")),
                escape_xml(summary),
                escape_xml(release.author.as_deref().unwrap_or(&author))
            )
        })
        .collect();
    format!(
        "<?xml version=\"1.0\" encoding=\"utf-8\"?>
<feed xmlns=\"http://www.w3.org/2005/Atom\">
  <title>{}</title>
  <subtitle>{}</subtitle>
  <link href=\"{}\" rel=\"self\" type=\"application/atom+xml\"/>
  <link href=\"{}\" rel=\"alternate\" type=\"text/html\"/>
  <id>{}</id>
  <updated>{}</updated>
  <author>
    <name>{}</name>
    <uri>https://github.com/velella-sh/ebb</uri>
  </author>
{}
</feed>
",
        escape_xml(&title),
        escape_xml(&subtitle),
        escape_xml(&feed_url),
        escape_xml(&site_url),
        escape_xml(&site_url),
        escape_xml(&updated),
        escape_xml(&author),
        entries.join("\n")
    )
}

/// Puts a release entry under the title of an existing changelog.
pub fn prepend_changelog_entry(existing: &str, entry: &str) -> String {
    match js::first(re!(r"^(#\s+[^\n]+\n+)([\s\S]*)$"), existing) {
        None => format!(
            "# Ebb Lifecycle Data Changelog\n\n{entry}\n\n{}\n",
            js::trim(existing)
        ),
        Some(found) => format!(
            "{}{entry}\n\n{}\n",
            js::group(&found, 1),
            js::trim(js::group(&found, 2))
        ),
    }
}

/// Links the rule ids of both changelog files under `root`; a missing file is skipped.
pub fn regenerate_changelogs(root: &Path, base_url: Option<&str>) {
    for file in ["DATA-CHANGELOG.md", "docs/data-changelog.md"] {
        let path = root.join(file);
        let Ok(content) = std::fs::read_to_string(&path) else {
            continue;
        };
        if std::fs::write(&path, link_rule_ids_in_markdown(&content, base_url)).is_ok() {
            println!("Linked rule IDs in {file}");
        }
    }
}

fn write(path: &Path, contents: &str) -> Result<()> {
    if let Some(parent) = path.parent().filter(|p| !p.as_os_str().is_empty()) {
        std::fs::create_dir_all(parent)?;
    }
    Ok(std::fs::write(path, contents)?)
}

/// `data-changelog [--from T] [--to T] [--version V] [--date D] [--pr N] [--out-md F]`.
pub fn main(arguments: &[String]) -> Result<u8> {
    if arguments.iter().any(|a| a == "--regenerate") {
        regenerate_changelogs(Path::new("."), None);
        return Ok(0);
    }
    let option = |name: &str| {
        let at = arguments.iter().position(|a| a == name)?;
        arguments.get(at + 1).map(String::as_str)
    };
    let version = option("--version").unwrap_or("0.4.0");
    let date = option("--date").map_or_else(today, str::to_owned);
    let author = option("--contributor");
    let out_md = Path::new(option("--out-md").unwrap_or("DATA-CHANGELOG.md"));
    let feed = Path::new(option("--out-feed").unwrap_or("docs/data-changelog.atom"));
    let result = diff(
        Some(&Value::from(option("--from").unwrap_or("bundled"))),
        Some(&Value::from(option("--to").unwrap_or("active"))),
        &DiffOptions::default(),
    )
    .map_err(|e| Error(e.message))?;
    let section = format_changelog_section(
        &result,
        &ChangelogFormatOptions {
            version,
            date: Some(&date),
            pull_request: option("--pr"),
            contributor: author,
            base_url: None,
        },
    );
    let outputs = std::iter::once(out_md).chain(option("--out-doc").map(Path::new));
    for path in outputs {
        let existing = std::fs::read_to_string(path).unwrap_or_default();
        write(path, &prepend_changelog_entry(&existing, &section))?;
        println!("Updated {} with data release [{version}]", path.display());
    }
    let summary = &result["summary"];
    let release = ChangelogRelease {
        version: version.to_owned(),
        date: date.clone(),
        summary: format!(
            "Ebb lifecycle data release {version}: {} added, {} changed, {} removed.",
            summary["added"], summary["changed"], summary["removed"]
        ),
        content: format!("<pre>{}</pre>", escape_xml(&section)),
        author: Some(author.unwrap_or("Ebb Maintainers").to_owned()),
    };
    write(
        feed,
        &generate_atom_feed(&[release], &AtomFeedOptions::default()),
    )?;
    println!("Wrote Atom feed to {}", feed.display());
    Ok(0)
}
