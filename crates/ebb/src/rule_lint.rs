//! Ported from `src/rule-lint.ts`.

use std::path::Path;
use std::sync::LazyLock;

use indexmap::{IndexMap, IndexSet};
use regex::Regex;
use serde_json::{Map, Value, json};

use crate::errors::EbbError;
use crate::purl::{identity_of, parse_purl};
use crate::registry::{js_string, registry_v2_issues};
use crate::successor_text::has_unstructured_named_successor;
use crate::validate::discover::{relative, resolve};
use crate::validate::js;
use crate::vers::parse_vers;

/// `{ file, line, ruleId?, message, hint }`
fn issue(file: &str, line: usize, rule: Option<&str>, message: String, hint: &str) -> Value {
    let mut out = Map::new();
    out.insert("file".to_owned(), file.into());
    out.insert("line".to_owned(), line.into());
    if let Some(rule) = rule {
        out.insert("ruleId".to_owned(), rule.into());
    }
    out.insert("message".to_owned(), message.into());
    out.insert("hint".to_owned(), hint.into());
    out.into()
}

pub fn is_registry_file(name: &str) -> bool {
    name.ends_with(".json")
        && !matches!(name, "aliases.json" | "declared.json" | "sources.lock.json")
        && !name.ends_with("-shas.json")
}

/// Every lifecycle registry under `root/registry`, in a stable order.
pub fn default_rule_files(root: &Path) -> Result<Vec<String>, EbbError> {
    let directory = root.join("registry");
    let mut files = Vec::new();
    for entry in std::fs::read_dir(&directory)? {
        let entry = entry?;
        let name = entry.file_name().to_string_lossy().into_owned();
        if entry.file_type()?.is_file() && is_registry_file(&name) {
            files.push(directory.join(name).to_string_lossy().into_owned());
        }
    }
    files.sort_by(|left, right| js::locale_compare(left, right));
    Ok(files)
}

fn display_path(file: &str) -> String {
    let cwd = std::env::current_dir().unwrap_or_default();
    let path = relative(&cwd, &resolve(&cwd, Path::new(file)));
    if path == "." {
        file.to_owned()
    } else {
        path.replace('\\', "/")
    }
}

/// Starts of every line, so a byte offset becomes a 1-based line number.
fn line_starts(text: &str) -> Vec<usize> {
    std::iter::once(0)
        .chain(text.match_indices('\n').map(|(at, _)| at + 1))
        .collect()
}

fn line_at(starts: &[usize], index: usize) -> usize {
    starts.partition_point(|start| *start <= index)
}

#[derive(Clone, Copy)]
struct Span {
    start: usize,
    end: usize,
}

/// The text range of each rule, found by its id in document order.
fn rule_spans(text: &str, rules: &[Value]) -> Vec<Span> {
    let mut spans: Vec<Span> = Vec::new();
    let mut cursor = 0;
    for rule in rules {
        let mut start = cursor;
        if let Some(id) = rule["id"].as_str() {
            let pattern = format!(r#""id"\s*:\s*"{}""#, regex::escape(id));
            if let Some(found) = Regex::new(&pattern)
                .ok()
                .filter(|_| cursor <= text.len())
                .and_then(|pattern| pattern.find_at(text, cursor))
            {
                start = found.start();
            }
        }
        spans.push(Span {
            start,
            end: text.len(),
        });
        cursor = start + 1;
        while cursor < text.len() && !text.is_char_boundary(cursor) {
            cursor += 1;
        }
    }
    for index in 1..spans.len() {
        spans[index - 1].end = spans[index].start;
    }
    spans
}

fn pattern(source: &str) -> Regex {
    Regex::new(source).expect("a pattern")
}

static RULE_MESSAGE: LazyLock<Regex> = LazyLock::new(|| pattern(r#"(?s)^rule "([^"]+)": (.*)$"#));
static INDEX_MESSAGE: LazyLock<Regex> = LazyLock::new(|| pattern(r"(?s)^rules\[([0-9]+)\]: (.*)$"));
static UNKNOWN_FIELD: LazyLock<Regex> = LazyLock::new(|| pattern(r#"^unknown field "([^"]+)""#));
static FIELD: LazyLock<Regex> = LazyLock::new(|| pattern(r"^([a-zA-Z][a-zA-Z0-9]*)"));

/// The field a schema message is about, so the hint can point at its line.
fn field_of(message: &str) -> Option<&str> {
    UNKNOWN_FIELD
        .captures(message)
        .or_else(|| FIELD.captures(message))
        .and_then(|found| found.get(1))
        .map(|found| found.as_str())
}

fn line_for(text: &str, starts: &[usize], span: Span, field: Option<&str>) -> usize {
    if let Some(field) = field
        && let Some(found) = text
            .get(span.start..)
            .and_then(|rest| rest.find(&format!("\"{field}\"")))
        && span.start + found < span.end
    {
        return line_at(starts, span.start + found);
    }
    line_at(starts, span.start)
}

const HINTS: [(&str, &str); 30] = [
    (
        r"^id is duplicated",
        "Rule ids are global; keep one definition and rename the other.",
    ),
    (
        r"^id must use",
        r#"Use lowercase letters, numbers, dots, and hyphens, for example "npm.package.name.deprecated"."#,
    ),
    (
        r"^sources\[[0-9]+\]\.url must be an https URL",
        "Link the authoritative notice over https; http and relative URLs are not evidence.",
    ),
    (
        r"^sources\[[0-9]+\]\.accessedAt is required",
        "Add the day you read this source as accessedAt (YYYY-MM-DD); every finding shows it.",
    ),
    (
        r"^provenance\.reviewedAt must not be earlier",
        "Set reviewedAt to the date you last checked the sources; it cannot precede observedAt.",
    ),
    (
        r"must be a valid date",
        "Write a real calendar date as YYYY-MM-DD.",
    ),
    (
        r"^purl must be canonical",
        "Write the version-less canonical PURL, for example pkg:npm/request.",
    ),
    (
        r"^purl is invalid",
        "See the Package URL specification; the name must be percent-encoded when it is scoped.",
    ),
    (
        r"^vers is invalid",
        "Write a canonical VERS range such as vers:npm/>=2.0.0|<3.0.0.",
    ),
    (
        r"^vers scheme",
        "Use a version scheme that fits the purl type named in the message.",
    ),
    (
        r"^severity must be one of",
        "Use info, low, medium, high, or critical.",
    ),
    (
        r"^event must be one of",
        "Use deprecated, end-of-support, end-of-life, removed, scheduled-end-of-life, end-of-active-support, or end-of-extended-support.",
    ),
    (
        r"^a scheduled-end-of-life rule",
        "Give the announced date as deadline and set severity to low (decision 0010).",
    ),
    (
        r"^requires has unknown runtime",
        "Only node and python are known runtimes; drop the entry or open an issue to add one.",
    ),
    (
        r"^unknown field",
        "Remove the field, or name it x-<ecosystem> when it is a matching hint for one detector.",
    ),
    (
        r" is required$",
        "Add the field; every rule needs it. See docs/RULES.md for the field reference.",
    ),
    (
        r#"^ecosystem ".*" does not match"#,
        "Set the rule ecosystem to the registry ecosystem.",
    ),
    (
        r"^provenance\.method must be",
        r#"Set method to "manual", "imported", or "upstream"."#,
    ),
    (
        r"^provenance\.method is required",
        r#"Add "method": "manual", "imported", or "upstream" to provenance."#,
    ),
    (
        r"^provenance\.reviewers",
        "Keep historical reviewer identities as non-empty strings when supplied.",
    ),
    (
        r"^provenance\.importerVersion",
        "Give the importer version as a non-empty string.",
    ),
    (
        r"(?i)^provenance\.",
        r#"Record who reviewed the rule and when. See docs/RULES.md, "Provenance"."#,
    ),
    (
        r"^migration is not valid",
        "Check migration constraints, steps, and verification commands against docs/RULES.md.",
    ),
    (
        r"^usage must be",
        "Check each usage matcher: kind, language, and the fields that kind needs.",
    ),
    (
        r"^confidence must be one of",
        r#"Set confidence to "confirmed", "likely", or "tentative"."#,
    ),
    (
        r"^confidenceNote is required",
        "Explain why the rule has tentative confidence in confidenceNote.",
    ),
    (
        r"^confirmed confidence requires",
        "Record the date the rule was verified in provenance.reviewedAt before setting confirmed.",
    ),
    (
        r"is itself (deprecated|end-of-life|removed)",
        "Point replacements to active, supported components; do not recommend a component that is already deprecated or end-of-life.",
    ),
    (
        r"has a text replacement but no structured",
        "Add a structured replacements list with purl, name, and kind.",
    ),
    (
        r"replacements\[[0-9]+\]\.purl",
        "See the Package URL specification for valid Package URLs.",
    ),
];

fn hint_for(message: &str) -> &'static str {
    static COMPILED: LazyLock<Vec<(Regex, &str)>> = LazyLock::new(|| {
        HINTS
            .iter()
            .map(|(source, hint)| (pattern(source), *hint))
            .collect()
    });
    COMPILED
        .iter()
        .find(|(found, _)| found.is_match(message))
        .map_or("See the field reference in docs/RULES.md.", |(_, hint)| {
            hint
        })
}

/// The offset of the first unbalanced bracket or unterminated string.
fn structural_problem_offset(text: &str) -> usize {
    let bytes = text.as_bytes();
    let mut stack: Vec<(u8, usize)> = Vec::new();
    let mut index = 0;
    while index < bytes.len() {
        match bytes[index] {
            b'"' => {
                let mut end = index + 1;
                loop {
                    match bytes.get(end) {
                        None => return index,
                        Some(b'"') => break,
                        Some(b'\\') => end += 2,
                        Some(_) => end += 1,
                    }
                }
                index = end;
            }
            open @ (b'{' | b'[') => stack.push((open, index)),
            close @ (b'}' | b']') => {
                let expected = if close == b'}' { b'{' } else { b'[' };
                if stack.pop().is_none_or(|(open, _)| open != expected) {
                    return index;
                }
            }
            _ => {}
        }
        index += 1;
    }
    stack.last().map_or(0, |(_, at)| *at)
}

fn syntax_error_line(text: &str, starts: &[usize], message: &str) -> usize {
    let number = |label: &str| -> Option<usize> {
        let (_, rest) = message.split_once(label)?;
        rest.split(|c: char| !c.is_ascii_digit())
            .next()?
            .parse()
            .ok()
    };
    if let Some(position) = number("position ") {
        // The position counts UTF-16 units.
        let mut units = 0;
        let offset = text
            .char_indices()
            .find(|(_, c)| {
                let found = units >= position;
                units += c.len_utf16();
                found
            })
            .map_or(text.len(), |(at, _)| at);
        return line_at(starts, offset);
    }
    number("line ").unwrap_or_else(|| line_at(starts, structural_problem_offset(text)))
}

#[derive(Default)]
struct FileResult {
    rules: usize,
    issues: Vec<Value>,
    warnings: Vec<Value>,
    ids: Vec<(String, usize)>,
    parsed: Vec<(Value, usize)>,
}

/// Every schema problem in the document, each on the line of the rule and field it names.
fn registry_issue_list(
    value: &Value,
    shown: &str,
    text: &str,
    starts: &[usize],
    rules: &[Value],
    spans: &[Span],
) -> Vec<Value> {
    registry_v2_issues(value)
        .into_iter()
        .map(|message| {
            if let Some(found) = RULE_MESSAGE.captures(&message) {
                let index = rules.iter().position(|rule| rule["id"] == found[1]);
                let span = index.and_then(|at| spans.get(at).copied()).unwrap_or(Span {
                    start: 0,
                    end: text.len(),
                });
                let line = line_for(text, starts, span, field_of(&found[2]));
                let hint = hint_for(&found[2]);
                return issue(shown, line, Some(&found[1]), message.clone(), hint);
            }
            let indexed = INDEX_MESSAGE.captures(&message);
            let span = indexed
                .as_ref()
                .and_then(|found| found[1].parse::<usize>().ok())
                .and_then(|at| spans.get(at));
            let line = span.map_or(1, |span| line_at(starts, span.start));
            let hint = hint_for(
                indexed
                    .as_ref()
                    .map_or(&message, |found| found.get(2).map_or("", |m| m.as_str())),
            );
            issue(shown, line, None, message.clone(), hint)
        })
        .collect()
}

fn lint_file(file: &str) -> FileResult {
    let shown = display_path(file);
    let failed = |line, message, hint| FileResult {
        issues: vec![issue(&shown, line, None, message, hint)],
        ..FileResult::default()
    };
    let text = match std::fs::read(file) {
        Ok(bytes) => String::from_utf8_lossy(&bytes).into_owned(),
        Err(error) => {
            return failed(
                1,
                format!("cannot read the file: {error}"),
                "Check the path and file permissions.",
            );
        }
    };
    let starts = line_starts(&text);
    let value = match js::parse(&text) {
        Ok(value) => value,
        Err(error) => {
            return failed(
                syntax_error_line(&text, &starts, &error.message),
                format!("invalid JSON: {}", error.message),
                "Fix the JSON syntax; the linter needs a valid document before it can check rules.",
            );
        }
    };

    let rules = value["rules"].as_array().cloned().unwrap_or_default();
    let spans = rule_spans(&text, &rules);
    let mut out = FileResult {
        rules: rules.len(),
        issues: registry_issue_list(&value, &shown, &text, &starts, &rules, &spans),
        ..FileResult::default()
    };
    for (index, (rule, span)) in rules.iter().zip(&spans).enumerate() {
        if !rule.is_object() {
            continue;
        }
        let line = line_at(&starts, span.start);
        if let Some(id) = rule["id"].as_str() {
            out.ids.push((id.to_owned(), line));
        }
        if has_unstructured_named_successor(rule) {
            let name = rule
                .get("id")
                .filter(|id| !id.is_null())
                .map_or_else(|| index.to_string(), |id| js_string(Some(id)));
            out.warnings.push(issue(
                &shown,
                line_for(&text, &starts, *span, Some("replacement")),
                rule["id"].as_str(),
                format!("rule \"{name}\": has a text replacement but no structured replacements"),
                hint_for("has a text replacement but no structured"),
            ));
        }
        out.parsed.push((rule.clone(), line));
    }
    out
}

fn text_of(value: &Value) -> &str {
    value.as_str().unwrap_or_default()
}

fn ordered(issues: &mut [Value]) {
    issues.sort_by(|left, right| {
        js::locale_compare(text_of(&left["file"]), text_of(&right["file"]))
            .then_with(|| left["line"].as_u64().cmp(&right["line"].as_u64()))
            .then_with(|| js::locale_compare(text_of(&left["message"]), text_of(&right["message"])))
    });
}

/// Lints the registry files: `{ files, rules, issues, warnings }`. Issues fail validation.
pub fn lint_rule_files(files: &[String]) -> Value {
    let results: Vec<FileResult> = files.iter().map(|file| lint_file(file)).collect();
    let mut issues: Vec<Value> = results.iter().flat_map(|r| r.issues.clone()).collect();
    let mut warnings: Vec<Value> = results.iter().flat_map(|r| r.warnings.clone()).collect();
    let cwd = std::env::current_dir().unwrap_or_default();

    let mut first_use: IndexMap<&str, (&str, usize)> = IndexMap::new();
    for (result, file) in results.iter().zip(files) {
        for (id, line) in &result.ids {
            let Some(&(first, at)) = first_use.get(id.as_str()) else {
                first_use.insert(id, (file, *line));
                continue;
            };
            if resolve(&cwd, Path::new(first)) == resolve(&cwd, Path::new(file)) {
                continue;
            }
            let message = format!(
                "duplicate rule id \"{id}\": first defined in {}:{at}",
                display_path(first)
            );
            let hint = "Rule ids are global; keep one definition and rename the other.";
            issues.push(issue(&display_path(file), *line, Some(id), message, hint));
        }
    }

    // A replacement must not point at something already deprecated, end-of-life or removed.
    let identity = |purl: &Value| {
        let parsed = parse_purl(purl.as_str()?).ok()?;
        identity_of(&parsed).ok()
    };
    let mut by_identity: IndexMap<String, Vec<&Value>> = IndexMap::new();
    for (rule, _) in results.iter().flat_map(|result| &result.parsed) {
        if let Some(id) = identity(&rule["purl"]) {
            by_identity.entry(id).or_default().push(rule);
        }
    }
    let everything = |vers: &Value| vers.as_str().map(|v| parse_vers(v).map(|range| range.all));

    for (result, file) in results.iter().zip(files) {
        for (rule, line) in &result.parsed {
            for item in rule["replacements"].as_array().into_iter().flatten() {
                let Some(id) = identity(&item["purl"]) else {
                    continue;
                };
                for target in by_identity.get(&id).into_iter().flatten() {
                    let event = text_of(&target["event"]);
                    if !["deprecated", "end-of-life", "removed"].contains(&event) {
                        continue;
                    }
                    let ending = match everything(&target["vers"]) {
                        None | Some(Err(_) | Ok(true)) => true,
                        Some(Ok(false)) => !matches!(everything(&item["vers"]), Some(Ok(false))),
                    };
                    if ending {
                        let purl = js_string(item.get("purl"));
                        let message = format!(
                            "rule \"{}\": replacement \"{purl}\" is itself {event} (rule \"{}\")",
                            js_string(rule.get("id")),
                            js_string(target.get("id"))
                        );
                        issues.push(issue(
                            &display_path(file),
                            *line,
                            rule["id"].as_str(),
                            message,
                            hint_for(&format!("is itself {event}")),
                        ));
                    }
                }
            }
        }
    }

    ordered(&mut issues);
    ordered(&mut warnings);
    let shown: Vec<String> = files.iter().map(|file| display_path(file)).collect();
    let count: usize = results.iter().map(|result| result.rules).sum();
    json!({ "files": shown, "rules": count, "issues": issues, "warnings": warnings })
}

pub fn render_rule_lint_text(result: &Value) -> String {
    let empty = Vec::new();
    let issues = result["issues"].as_array().unwrap_or(&empty);
    let files = result["files"].as_array().map_or(0, Vec::len);
    let plural = |count: u64| if count == 1 { "" } else { "s" };
    if issues.is_empty() {
        let rules = result["rules"].as_u64().unwrap_or(0);
        return format!(
            "Checked {rules} rule{} in {files} file{}: no problems.",
            plural(rules),
            plural(files as u64)
        );
    }
    let mut lines: Vec<String> = issues
        .iter()
        .map(|found| {
            format!(
                "{}:{}: {}\n  hint: {}",
                text_of(&found["file"]),
                found["line"],
                text_of(&found["message"]),
                text_of(&found["hint"])
            )
        })
        .collect();
    let broken: IndexSet<&str> = issues.iter().map(|found| text_of(&found["file"])).collect();
    lines.push(String::new());
    lines.push(format!(
        "{} problem{} in {} of {files} file{}.",
        issues.len(),
        plural(issues.len() as u64),
        broken.len(),
        plural(files as u64)
    ));
    lines.join("\n")
}
