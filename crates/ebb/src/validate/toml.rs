//! Ported from `src/validate/toml.ts`.

use std::sync::LazyLock;

use indexmap::IndexMap;
use regex::{Captures, Regex};
use serde_json::{Map, Value, json};

use super::issues::pointer_segment;
use super::js;
use super::locations::{Source, SourceError};
use crate::errors::{EbbErrorCode, docs_link};
use crate::purl::{js_space, js_trim};

const QUOTED: &str = r#""(?:[^"\\]|\\[^\n\r\u{2028}\u{2029}])*"|'[^']*'"#;
/// JavaScript's `.`
const ANY: &str = r"[^\n\r\u{2028}\u{2029}]";
const LIFECYCLE: &str = "tool.lifecycle";
const RANGE_TABLE: &str = "tool.lifecycle.lines";

fn pattern(source: &str) -> Regex {
    Regex::new(source).expect("a pattern")
}

static ASSIGNMENT: LazyLock<Regex> =
    LazyLock::new(|| pattern(&format!(r"^([A-Za-z0-9_-]+)\s*=\s*({ANY}*)$")));
static TOKEN: LazyLock<Regex> = LazyLock::new(|| pattern(&format!("^(?:{QUOTED}|true|false)$")));
static FIELDS: LazyLock<Regex> = LazyLock::new(|| pattern(&format!(r#"(?:{QUOTED}|[^,"'])+"#)));
static COMMENT: LazyLock<Regex> = LazyLock::new(|| pattern(&format!("{QUOTED}|(#{ANY}*)$")));
static HEADER: LazyLock<Regex> = LazyLock::new(|| pattern(r"^(\[\[?)([A-Za-z0-9_.\s-]+)\]\]?$"));
static EXPECTED: LazyLock<Regex> = LazyLock::new(|| pattern(r"^\[\[?tool\.lifecycle(?:[.\]]|$)"));
static PROJECT_NAME: LazyLock<Regex> =
    LazyLock::new(|| pattern(r#"^(?:name\s*=|["']name["']\s*=)"#));
static MULTILINE: LazyLock<Regex> =
    LazyLock::new(|| pattern(&format!(r#"=\s*("""|''')({ANY}*)$"#)));

fn read_value(raw: &str) -> Result<Value, String> {
    // The message of an `EbbError("data-unavailable")`.
    let fail = |message: &str| {
        Err(format!(
            "{message} {}",
            docs_link(EbbErrorCode::DataUnavailable)
        ))
    };
    if raw.is_empty() {
        return fail("expected a value");
    }
    if TOKEN.is_match(raw) {
        if raw.starts_with('\'') {
            return Ok(raw[1..raw.len() - 1].into());
        }
        return js::parse(raw).map_err(|error| error.message);
    }
    if raw.len() > 1 && raw.starts_with('{') && raw.ends_with('}') {
        let inner = js_trim(&raw[1..raw.len() - 1]);
        let mut result = Map::new();
        if inner.is_empty() {
            return Ok(result.into());
        }
        let fields: Vec<&str> = FIELDS
            .find_iter(inner)
            .map(|field| field.as_str())
            .collect();
        // Preserve empty, trailing and leading separators so malformed inline tables do not pass.
        if fields.join(",") != inner {
            return fail("invalid inline table");
        }
        for field in fields {
            let Some(found) = ASSIGNMENT
                .captures(js_trim(field))
                .filter(|found| !result.contains_key(&found[1]))
            else {
                return fail("invalid or duplicate inline table key");
            };
            if found[2].starts_with('{') {
                return fail("nested inline tables are unsupported");
            }
            result.insert(found[1].to_owned(), read_value(&found[2])?);
        }
        return Ok(result.into());
    }
    fail("use a quoted string, a boolean, or an inline table")
}

/// `text.split(/\r\n?|\n/)`
fn split_lines(text: &str) -> impl Iterator<Item = &str> {
    text.split('\n')
        .flat_map(|part| part.strip_suffix('\r').unwrap_or(part).split('\r'))
}

pub fn toml_source(file: &str, text: &str) -> Result<Source, SourceError> {
    let mut values = Map::new();
    let mut project = Map::new();
    let mut ranges: Vec<Map<String, Value>> = Vec::new();
    // How many keys `values` had when `lines` was first added to it.
    let mut ranges_at = 0;
    let mut lines = IndexMap::new();
    let mut table = String::new();
    let mut multiline: Option<String> = None;
    let mut started = false;

    for (index, raw) in split_lines(text).enumerate() {
        let line = index + 1;
        let reject = |message: String| SourceError {
            file: file.to_owned(),
            line,
            message,
        };
        if let Some(quote) = &multiline {
            if raw.contains(quote.as_str()) {
                multiline = None;
            }
            continue;
        }
        let stripped = COMMENT.replace_all(raw, |found: &Captures| {
            if found.get(1).is_some() {
                String::new()
            } else {
                found[0].to_owned()
            }
        });
        let clean = js_trim(&stripped);
        if clean.is_empty() {
            continue;
        }
        if clean.starts_with('[') {
            let compact: String = clean
                .chars()
                .filter(|c| !js_space(*c) && !matches!(c, '"' | '\''))
                .collect();
            let expected = EXPECTED.is_match(&compact);
            let header = HEADER
                .captures(clean)
                .filter(|header| clean.ends_with("]]") == (&header[1] == "[["));
            let Some(header) = header else {
                if expected {
                    return Err(reject("unsupported lifecycle table syntax".to_owned()));
                }
                table.clear();
                continue;
            };
            table = js_trim(&header[2]).to_owned();
            if expected && table.contains(js_space) {
                return Err(reject("unsupported lifecycle table syntax".to_owned()));
            }
            if table == LIFECYCLE && &header[1] == "[" && !started {
                started = true;
                lines.insert("/tool/lifecycle".to_owned(), line);
            } else if table == RANGE_TABLE && &header[1] == "[[" && started {
                if values.contains_key("lines") {
                    return Err(reject(
                        "lines must use [[tool.lifecycle.lines]] tables".to_owned(),
                    ));
                }
                if ranges.is_empty() {
                    ranges_at = values.len();
                    lines.insert("/tool/lifecycle/lines".to_owned(), line);
                }
                lines.insert(format!("/tool/lifecycle/lines/{}", ranges.len()), line);
                ranges.push(Map::new());
            } else if table == LIFECYCLE || table.starts_with("tool.lifecycle.") {
                return Err(reject(
                    "use one [tool.lifecycle] table followed by [[tool.lifecycle.lines]] tables"
                        .to_owned(),
                ));
            }
            continue;
        }

        let found = ASSIGNMENT.captures(clean);
        let project_name = table == "project" && PROJECT_NAME.is_match(clean);
        if !project_name && table != LIFECYCLE && table != RANGE_TABLE {
            // Ignore other TOML values and any table-shaped lines inside their multiline strings.
            if let Some(string) = MULTILINE.captures(clean)
                && !string[2].contains(&string[1])
            {
                multiline = Some(string[1].to_owned());
            }
            continue;
        }
        let Some(found) = found else {
            return Err(reject("expected a bare key followed by =".to_owned()));
        };
        let key = &found[1];
        let count = ranges.len();
        let target = if project_name {
            &mut project
        } else if table == LIFECYCLE {
            &mut values
        } else {
            // A `[[tool.lifecycle.lines]]` header before `[tool.lifecycle]` is refused above.
            match ranges.last_mut() {
                Some(range) => range,
                None => return Err(reject("expected a bare key followed by =".to_owned())),
            }
        };
        if target.contains_key(key) {
            return Err(reject(format!("duplicate key {key}")));
        }
        let value = read_value(&found[2]).map_err(reject)?;
        target.insert(key.to_owned(), value);
        let pointer = if project_name {
            "/project/name".to_owned()
        } else if table == LIFECYCLE {
            format!("/tool/lifecycle/{}", pointer_segment(key))
        } else {
            let at = count - 1;
            format!("/tool/lifecycle/lines/{at}/{}", pointer_segment(key))
        };
        lines.insert(pointer, line);
    }
    if !ranges.is_empty() {
        let mut entries: Vec<(String, Value)> = values.into_iter().collect();
        let ranges = ranges.into_iter().map(Value::Object).collect();
        entries.insert(ranges_at, ("lines".to_owned(), Value::Array(ranges)));
        values = entries.into_iter().collect();
    }
    let tool = if started {
        json!({ "lifecycle": values })
    } else {
        json!({})
    };
    Ok(Source {
        file: file.to_owned(),
        input: json!({ "project": project, "tool": tool }),
        lines,
    })
}
