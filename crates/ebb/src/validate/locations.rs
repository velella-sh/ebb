//! Ported from `src/validate/locations.ts`.

use std::sync::LazyLock;

use indexmap::IndexMap;
use regex::Regex;
use serde_json::Value;

use super::issues::pointer_segment;
use super::js;

#[derive(Clone, Debug)]
pub struct Source {
    pub file: String,
    pub input: Value,
    pub lines: IndexMap<String, usize>,
}

#[derive(Debug)]
pub struct SourceError {
    pub file: String,
    pub line: usize,
    pub message: String,
}

pub fn source_line(lines: &IndexMap<String, usize>, mut pointer: &str) -> usize {
    while !pointer.is_empty() {
        if let Some(line) = lines.get(pointer) {
            return *line;
        }
        pointer = &pointer[..pointer.rfind('/').unwrap_or(0)];
    }
    lines.get("").copied().unwrap_or(1)
}

static JSON_TOKENS: LazyLock<Regex> = LazyLock::new(|| {
    let space = r"\t\n\x0B\x0C\r \u{A0}\u{1680}\u{2000}-\u{200A}\u{2028}\u{2029}\u{202F}\u{205F}\u{3000}\u{FEFF}";
    Regex::new(&format!(
        r#""(?:[^"\\]|\\[^\n\r\u{{2028}}\u{{2029}}])*"|[{{}}\[\],:]|[^{space}{{}}\[\],:"]+"#
    ))
    .expect("a pattern")
});

static PLAIN_TOKEN: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r#"^(?:["{}\[\],:]|true$|false$|null$|-?[0-9])"#).expect("a pattern")
});

/// `text.split(/\r\n?|\n/).length`
fn line_count(text: &str) -> usize {
    let bytes = text.as_bytes();
    1 + bytes
        .iter()
        .enumerate()
        .filter(|(at, byte)| {
            **byte == b'\n' || (**byte == b'\r' && bytes.get(at + 1) != Some(&b'\n'))
        })
        .count()
}

/// The byte offset of a UTF-16 position.
fn byte_offset(text: &str, position: usize) -> usize {
    let mut units = 0;
    for (at, c) in text.char_indices() {
        if units >= position {
            return at;
        }
        units += c.len_utf16();
    }
    text.len()
}

pub fn json_source(file: &str, text: &str) -> Result<Source, SourceError> {
    let input = js::parse(text).map_err(|error| {
        let position = error
            .message
            .split_once(" at position ")
            .and_then(|(_, rest)| {
                rest.split(|c: char| !c.is_ascii_digit())
                    .next()?
                    .parse()
                    .ok()
            });
        let offset = match position {
            Some(position) => byte_offset(text, position),
            None if error.message.contains("end of JSON") => text.len(),
            None => JSON_TOKENS
                .find_iter(text)
                .find(|token| !PLAIN_TOKEN.is_match(token.as_str()))
                .map_or(0, |token| token.start()),
        };
        SourceError {
            file: file.to_owned(),
            line: line_count(&text[..offset]),
            message: error.message,
        }
    })?;

    struct Frame {
        path: String,
        next: Option<String>,
        index: Option<usize>,
    }
    let mut frames: Vec<Frame> = Vec::new();
    let mut lines = IndexMap::new();
    let mut cursor = 0;
    let mut line = 1;
    for token in JSON_TOKENS.find_iter(text) {
        let value = token.as_str();
        line += line_count(&text[cursor..token.start()]) - 1;
        cursor = token.end();
        if value == "}" || value == "]" {
            frames.pop();
            continue;
        }
        if value == "," || value == ":" {
            continue;
        }
        let mut pointer = String::new();
        if let Some(frame) = frames.last_mut() {
            if frame.index.is_none() && frame.next.is_none() {
                let key = js::parse(value).unwrap_or_default();
                frame.next = Some(pointer_segment(key.as_str().unwrap_or_default()));
                continue;
            }
            let segment = match frame.index.as_mut() {
                Some(index) => {
                    *index += 1;
                    (*index - 1).to_string()
                }
                None => frame.next.take().unwrap_or_default(),
            };
            pointer = format!("{}/{segment}", frame.path);
            frame.next = None;
        }
        lines.insert(pointer.clone(), line);
        if value == "{" || value == "[" {
            frames.push(Frame {
                path: pointer,
                next: None,
                index: (value == "[").then_some(0),
            });
        }
    }
    Ok(Source {
        file: file.to_owned(),
        input,
        lines,
    })
}
