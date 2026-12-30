//! Ported from `tools/docs/markdown.ts`: table cells and link verification.
//!
//! Skipped: the YAML front matter check, which needs a YAML parser that is not an approved crate.

use crate::Result;
use crate::js::{self, re};
use serde::Serialize;
use std::collections::{HashMap, HashSet};
use std::path::{Component, Path, PathBuf};
use std::time::Duration;

/// Text for one Markdown table cell.
pub fn escape_table_cell(text: &str) -> String {
    let text = text.replace('\\', "\\\\").replace('|', "\\|");
    text.replace("\r\n", " ").replace(['\r', '\n'], " ")
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MarkdownLink {
    pub file: String,
    pub line: usize,
    pub text: String,
    pub url: String,
    pub is_internal: bool,
}

#[derive(Debug, PartialEq, Serialize)]
pub struct BrokenLinkReport {
    pub file: String,
    pub line: usize,
    pub url: String,
    pub reason: String,
}

fn hyphenate(text: &str, pattern: &fancy_regex::Regex) -> String {
    js::replace_all(pattern, js::trim(text), |_| "-".to_owned())
}

/// The URL anchor of a heading.
pub fn slugify_heading(heading: &str) -> String {
    let lower = heading.to_lowercase();
    let kept = js::replace_all(
        re!(r#"[`~!@#$%^&*()_|+=?;:'",.<>{}\[\]\\/]"#),
        &lower,
        |_| String::new(),
    );
    hyphenate(&kept, re!(r"\s+"))
}

/// The anchor slugs a Markdown text offers.
pub fn extract_headings(content: &str) -> HashSet<String> {
    let mut anchors = HashSet::new();
    let words = re!(r"[^\w\s-]");
    for line in content.split('\n') {
        let trimmed = js::trim(line);
        if !trimmed.starts_with('#') {
            continue;
        }
        let Some(found) = js::first(re!(r"^#+\s+(.*)$"), trimmed) else {
            continue;
        };
        let raw = js::trim(js::group(&found, 1));
        if raw.is_empty() {
            continue;
        }
        anchors.insert(slugify_heading(raw));
        let lower = raw.to_lowercase();
        let strip = |text: &str| js::replace_all(words, text, |_| String::new());
        // GitHub turns every space into a hyphen.
        anchors.insert(hyphenate(&strip(&lower), re!(r"\s")));
        for replacement in [" ", "-"] {
            let replaced = lower.replace(['/', '&'], replacement);
            anchors.insert(hyphenate(&strip(&replaced), re!(r"\s+")));
        }
    }
    anchors
}

/// `path.resolve`: joins and removes `.` and `..` without reading the disk.
fn resolve(base: &str, path: &str) -> String {
    let mut out = PathBuf::new();
    for component in Path::new(base).join(path).components() {
        match component {
            Component::CurDir => {}
            Component::ParentDir => {
                out.pop();
            }
            other => out.push(other),
        }
    }
    out.to_string_lossy().into_owned()
}

fn join(base: &str, path: &str) -> String {
    resolve(base, path.trim_start_matches('/'))
}

fn directory_of(path: &str) -> String {
    Path::new(path)
        .parent()
        .map(|p| p.to_string_lossy().into_owned())
        .filter(|p| !p.is_empty())
        .unwrap_or_else(|| ".".to_owned())
}

fn markdown_extension(path: &str) -> bool {
    Path::new(path).extension().is_some_and(|e| e == "md")
}

/// Markdown files under `directory`, without hidden folders, dependencies and build output.
pub fn get_markdown_files(directory: &str) -> Result<Vec<String>> {
    let mut list = Vec::new();
    if !Path::new(directory).exists() {
        return Ok(list);
    }
    let mut entries = std::fs::read_dir(directory)?.collect::<std::io::Result<Vec<_>>>()?;
    entries.sort_by_key(|entry| entry.file_name());
    for entry in entries {
        let name = entry.file_name().to_string_lossy().into_owned();
        if name.starts_with('.') {
            continue;
        }
        let full = join(directory, &name);
        let kind = entry.file_type()?;
        if kind.is_dir() && name != "node_modules" && name != "dist" {
            list.extend(get_markdown_files(&full)?);
        } else if kind.is_file() && name.ends_with(".md") {
            list.push(full);
        }
    }
    Ok(list)
}

/// Site permalinks in the docs, by path.
pub fn build_permalink_map(docs: &str) -> Result<HashMap<String, String>> {
    let mut permalinks = HashMap::new();
    for full in get_markdown_files(docs)? {
        let content = std::fs::read_to_string(&full)?;
        if let Some(found) = js::first(re!(r"permalink:\s*([^\s]+)"), &content) {
            let raw = js::trim(js::group(&found, 1)).to_owned();
            let bare = raw.strip_suffix('/').unwrap_or(&raw).to_owned();
            if !raw.ends_with('/') {
                permalinks.insert(format!("{raw}/"), full.clone());
            }
            permalinks.insert(raw, full.clone());
            permalinks.insert(bare, full.clone());
        }
        let name = full.rsplit('/').next().unwrap_or_default();
        let name = name.strip_suffix(".md").unwrap_or(name);
        let folder = directory_of(&full).replacen(docs, "", 1);
        let joined = format!("{folder}/{name}");
        let relative = format!("/{}", joined.trim_start_matches('/'));
        permalinks.insert(format!("{relative}/"), full.clone());
        permalinks.insert(relative, full.clone());
    }
    Ok(permalinks)
}

/// `internal`, `http`, or `other` for other URI schemes.
pub fn categorize_url(url: &str) -> &'static str {
    if url.is_empty() {
        "other"
    } else if url.starts_with("http://") || url.starts_with("https://") {
        "http"
    } else if js::test(re!(r"^[a-z][a-z0-9+.-]*:", "i"), url) {
        "other"
    } else {
        "internal"
    }
}

/// Every link and image source outside code blocks, with its line.
pub fn extract_markdown_links(content: &str, file: &str) -> Vec<MarkdownLink> {
    let mut links = Vec::new();
    let mut in_code = false;
    for (index, line) in content.split('\n').enumerate() {
        if js::trim(line).starts_with("```") {
            in_code = !in_code;
            continue;
        }
        if in_code {
            continue;
        }
        let mut push = |text: &str, url: &str| {
            let category = categorize_url(url);
            if category != "other" {
                links.push(MarkdownLink {
                    file: file.to_owned(),
                    line: index + 1,
                    text: text.to_owned(),
                    url: url.to_owned(),
                    is_internal: category == "internal",
                });
            }
        };
        let link = re!(r#"\[([^\]]*)\]\((?:<([^>]+)>(?:\s+(?:"[^"]*"|'[^']*'))?|([^)]+))\)"#);
        for found in js::matches(link, line) {
            let bracketed = found.get(2).is_some();
            let mut url = if bracketed {
                js::group(&found, 2)
            } else {
                js::trim(js::group(&found, 3))
            };
            // An optional title, as in [text](url "title").
            if let Some(space) = url.find(' ')
                && !bracketed
                && space > 0
                && url.ends_with(['"', '\''])
            {
                url = js::trim(&url[..space]);
            }
            push(js::group(&found, 1), url);
        }
        for found in js::matches(re!(r#"<img[^>]+src=["']([^"']+)["']"#), line) {
            push("img", js::trim(js::group(&found, 1)));
        }
    }
    links
}

fn exists(path: &str) -> bool {
    Path::new(path).exists()
}

/// The file and anchor an internal link points at.
pub fn resolve_internal_link(
    link: &MarkdownLink,
    root: &str,
    permalinks: &HashMap<String, String>,
) -> (Option<String>, Option<String>) {
    let mut parts = link.url.split('#');
    let address = parts.next().unwrap_or_default();
    let anchor = parts
        .next()
        .filter(|a| !a.is_empty())
        .map(str::to_lowercase);
    // A query belongs to the page's address, not to the file name.
    let path = address.split('?').next().unwrap_or_default();
    if path.is_empty() {
        return (Some(link.file.clone()), anchor);
    }
    if path.starts_with('/') {
        if let Some(target) = permalinks.get(path).filter(|t| exists(t)) {
            return (Some(target.clone()), anchor);
        }
        let docs = path
            .strip_prefix("/ebb/")
            .or_else(|| path.strip_prefix('/'))
            .unwrap_or(path);
        for candidate in [join(root, path), join(&join(root, "docs"), docs)] {
            if exists(&candidate) {
                return (Some(candidate), anchor);
            }
        }
    }
    let current = directory_of(&link.file);
    let mut candidates = vec![resolve(&current, path)];
    let name = path.rsplit('/').next().unwrap_or_default();
    if Path::new(name).extension().is_none() {
        candidates.push(resolve(&current, &format!("{path}.md")));
        candidates.push(resolve(&resolve(&current, path), "index.md"));
    }
    candidates.push(resolve(root, path));
    (candidates.into_iter().find(|c| exists(c)), anchor)
}

/// Broken internal links of the files.
pub fn check_internal_links(files: &[String], root: &str) -> Result<Vec<BrokenLinkReport>> {
    let permalinks = build_permalink_map(&join(root, "docs"))?;
    let mut broken = Vec::new();
    let mut headings: HashMap<String, HashSet<String>> = HashMap::new();
    for file in files.iter().filter(|f| exists(f)) {
        let content = std::fs::read_to_string(file)?;
        for link in extract_markdown_links(&content, file) {
            if !link.is_internal {
                continue;
            }
            let (target, anchor) = resolve_internal_link(&link, root, &permalinks);
            let report = |reason| BrokenLinkReport {
                file: link.file.clone(),
                line: link.line,
                url: link.url.clone(),
                reason,
            };
            let Some(target) = target.filter(|t| exists(t)) else {
                broken.push(report(format!(
                    "Target file does not exist: \"{}\"",
                    link.url
                )));
                continue;
            };
            let Some(anchor) = anchor.filter(|_| markdown_extension(&target)) else {
                continue;
            };
            if !headings.contains_key(&target) {
                let text = std::fs::read_to_string(&target)?;
                headings.insert(target.clone(), extract_headings(&text));
            }
            let known = &headings[&target];
            if known.is_empty() || known.contains(&anchor) {
                continue;
            }
            let text = std::fs::read_to_string(&target)?;
            let custom = [
                format!("id=\"{anchor}\""),
                format!("id='{anchor}'"),
                format!("{{#{anchor}}}"),
            ];
            if !custom.iter().any(|c| text.contains(c.as_str())) {
                broken.push(report(format!(
                    "Heading anchor \"#{anchor}\" not found in {target}"
                )));
            }
        }
    }
    Ok(broken)
}

/// The status of one request: `method`, URL and time limit.
pub type Probe<'a> = &'a dyn Fn(&str, &str, Duration) -> std::result::Result<u16, String>;

/// A [`Probe`] over the network.
pub fn probe(method: &str, url: &str, timeout: Duration) -> std::result::Result<u16, String> {
    let agent: ureq::Agent = ureq::Agent::config_builder()
        .timeout_global(Some(timeout))
        .http_status_as_error(false)
        .build()
        .into();
    let request = if method == "HEAD" {
        agent.head(url)
    } else {
        agent.get(url)
    };
    request
        .header("User-Agent", "ebb-link-checker/1.0")
        .call()
        .map(|response| response.status().as_u16())
        .map_err(|_| "fetch failed".to_owned())
}

/// External links that answer with an error, or not at all.
pub fn check_external_links(
    files: &[String],
    timeout: Duration,
    request: Probe,
) -> Result<Vec<BrokenLinkReport>> {
    let mut links = Vec::new();
    for file in files.iter().filter(|f| exists(f)) {
        let content = std::fs::read_to_string(file)?;
        links.extend(
            extract_markdown_links(&content, file)
                .into_iter()
                .filter(|l| !l.is_internal),
        );
    }
    let failed = |status: u16| status >= 400 && status != 403 && status != 401;
    let check = |url: &str| -> Option<String> {
        let status = request("HEAD", url, timeout).and_then(|status| {
            // Some servers do not support HEAD.
            if failed(status) {
                request("GET", url, timeout)
            } else {
                Ok(status)
            }
        });
        match status {
            Ok(status) => failed(status).then(|| format!("HTTP {status}")),
            Err(message) => Some(message),
        }
    };
    let mut checked: HashMap<String, Option<String>> = HashMap::new();
    let mut broken = Vec::new();
    for link in links {
        let reason = checked
            .entry(link.url.clone())
            .or_insert_with(|| check(&link.url));
        if let Some(reason) = reason {
            broken.push(BrokenLinkReport {
                file: link.file,
                line: link.line,
                url: link.url,
                reason: reason.clone(),
            });
        }
    }
    Ok(broken)
}

/// `markdown [--check-internal] [--check-external]`, run at the repository root.
pub fn main(arguments: &[String]) -> Result<u8> {
    let root = std::env::current_dir()?.to_string_lossy().into_owned();
    let has = |flag: &str| arguments.iter().any(|a| a == flag);
    let internal = has("--check-internal") || (!has("--check-external") && arguments.is_empty());
    let mut files = vec![join(&root, "README.md")];
    files.extend(get_markdown_files(&join(&root, "docs"))?);
    let shown = |item: &BrokenLinkReport| {
        let file = item.file.replacen(&format!("{root}/"), "", 1);
        format!(
            "  {file}:{} -> \"{}\" ({})",
            item.line, item.url, item.reason
        )
    };
    if internal {
        let broken = check_internal_links(&files, &root)?;
        if !broken.is_empty() {
            eprintln!(
                "\n❌ Found {} broken internal markdown links:",
                broken.len()
            );
            broken.iter().for_each(|item| eprintln!("{}", shown(item)));
            return Ok(1);
        }
        println!(
            "✔ All internal documentation links verified across {} markdown files.",
            files.len()
        );
    }
    if has("--check-external") {
        println!(
            "ℹ Scanning external links across {} markdown files (non-blocking report)...",
            files.len()
        );
        let broken = check_external_links(&files, Duration::from_secs(5), &probe)?;
        if broken.is_empty() {
            println!("✔ All external documentation links reachable.");
        } else {
            println!(
                "⚠ Found {} potentially broken external links:",
                broken.len()
            );
            broken.iter().for_each(|item| println!("{}", shown(item)));
        }
    }
    Ok(0)
}
