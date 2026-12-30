//! Ported from `tools/release/prepare.ts`: bumps every manifest by 0.0.1 and writes release notes.

use crate::js::{self, re};
use crate::{Error, Result};
use indexmap::IndexMap;
use serde::Deserialize;
use serde_json::{Value, json};
use std::path::Path;
use velella_ebb::validate::js::{parse, stringify};

const FILES: [&str; 3] = ["package.json", "jsr.json", "server.json"];

/// One-time release transitions approved before a version moves to the next minor line.
pub const APPROVED_TRANSITIONS: [(&str, &str); 1] = [("0.2.10", "0.3.0")];

/// The approved next release version.
pub fn next_release(version: &str) -> Result<String> {
    if let Some((_, to)) = APPROVED_TRANSITIONS
        .iter()
        .find(|(from, _)| *from == version)
    {
        return Ok((*to).to_owned());
    }
    let Some(found) = js::first(re!(r"^(\d+)\.(\d+)\.(\d+)$"), version) else {
        return Err(Error(format!(
            "Cannot bump {version}: only plain MAJOR.MINOR.PATCH versions are released automatically."
        )));
    };
    let patch: u64 = js::group(&found, 3).parse().unwrap_or(0);
    Ok(format!(
        "{}.{}.{}",
        js::group(&found, 1),
        js::group(&found, 2),
        patch + 1
    ))
}

fn read_json(text: &str) -> Result<Value> {
    parse(text).map_err(|e| Error(e.message))
}

fn shown(version: &Value) -> &str {
    version.as_str().unwrap_or("undefined")
}

/// The three manifests, keyed by file name, with the version replaced.
pub fn bump_manifests(
    manifests: &IndexMap<String, String>,
    from: &str,
    to: &str,
) -> Result<IndexMap<String, String>> {
    if next_release(from)? != to {
        return Err(Error(format!("{from} to {to} is more than 0.0.1.")));
    }
    let mut out = IndexMap::new();
    for name in FILES {
        let mut data = read_json(manifests.get(name).map_or("", String::as_str))?;
        if data["version"] != from {
            return Err(Error(format!(
                "{name} is at {}, expected {from}.",
                shown(&data["version"])
            )));
        }
        data["version"] = json!(to);
        for package in data
            .get_mut("packages")
            .and_then(Value::as_array_mut)
            .into_iter()
            .flatten()
        {
            if let Some(version) = package.get("version") {
                if *version != from {
                    return Err(Error(format!(
                        "{name} package entry is at {}, expected {from}.",
                        shown(version)
                    )));
                }
                package["version"] = json!(to);
            }
        }
        out.insert(name.to_owned(), stringify(&data, 2) + "\n");
    }
    Ok(out)
}

#[derive(Clone, Debug, Deserialize)]
pub struct MergedPull {
    pub number: u64,
    pub title: String,
    #[serde(default)]
    pub author: Option<String>,
}

/// The notes of one release.
pub fn release_notes(version: &str, pulls: &[MergedPull], data_changelog: &str) -> String {
    let mut lines = vec![
        format!("## Ebb {version}"),
        String::new(),
        "### Merged pull requests".to_owned(),
        String::new(),
    ];
    if pulls.is_empty() {
        lines.push("No pull requests were merged since the previous release.".to_owned());
    }
    let mut sorted: Vec<&MergedPull> = pulls.iter().collect();
    sorted.sort_by_key(|pull| pull.number);
    for pull in sorted {
        let by = pull
            .author
            .as_deref()
            .filter(|a| !a.is_empty())
            .map_or(String::new(), |a| format!(" by @{a}"));
        lines.push(format!("- {} (#{}){by}", pull.title, pull.number));
    }
    let changelog = js::trim(data_changelog);
    lines.extend([
        String::new(),
        "### Data changelog".to_owned(),
        String::new(),
        if changelog.is_empty() {
            "No lifecycle data changes.".to_owned()
        } else {
            changelog.to_owned()
        },
        String::new(),
    ]);
    lines.join("\n")
}

/// `prepare <notes-out> <merged-pulls.json> <data-changelog.md>`, run at the repository root.
pub fn main(arguments: &[String]) -> Result<u8> {
    let [notes_file, pulls_file, changelog_file, ..] = arguments else {
        return Err(Error::new(
            "Usage: prepare.ts <notes-out> <merged-pulls.json> <data-changelog.md>",
        ));
    };
    let mut manifests = IndexMap::new();
    for file in FILES {
        manifests.insert(file.to_owned(), std::fs::read_to_string(file)?);
    }
    let from = read_json(&manifests["package.json"])?;
    let from = shown(&from["version"]).to_owned();
    let to = next_release(&from)?;
    for (file, text) in bump_manifests(&manifests, &from, &to)? {
        std::fs::write(Path::new(&file), text)?;
    }
    let pulls: Vec<MergedPull> = serde_json::from_str(&std::fs::read_to_string(pulls_file)?)?;
    let notes = release_notes(&to, &pulls, &std::fs::read_to_string(changelog_file)?);
    let changelog = std::fs::read_to_string("DATA-CHANGELOG.md")?;
    let removals = changelog
        .split(&format!("## Removals in {to}\n"))
        .nth(1)
        .and_then(|rest| rest.split("\n## ").next())
        .filter(|removals| !removals.is_empty());
    let notes = match removals {
        Some(removals) => format!("{notes}\n### Removals\n{removals}"),
        None => notes,
    };
    std::fs::write(notes_file, notes)?;
    println!("{to}");
    Ok(0)
}
