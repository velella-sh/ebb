//! Ported from `tools/importers/html.ts`: a small scanner that reads one tag at a time.

use crate::js::{self, re};

const NAMED_ENTITIES: [(&str, &str); 6] = [
    ("amp", "&"),
    ("apos", "'"),
    ("gt", ">"),
    ("lt", "<"),
    ("nbsp", " "),
    ("quot", "\""),
];

/// Decodes character references in one pass, so `&amp;lt;` becomes `&lt;`.
pub fn decode_entities(text: &str) -> String {
    if !text.contains('&') {
        return text.to_owned();
    }
    let reference = re!(r"&(?:#([0-9]{1,7})|#[xX]([0-9a-fA-F]{1,6})|([A-Za-z][A-Za-z0-9]{0,31}));");
    js::replace_all(reference, text, |found| {
        let whole = js::group(found, 0);
        let code = |value: Option<u32>| {
            value
                .and_then(char::from_u32)
                .map_or_else(|| whole.to_owned(), String::from)
        };
        if found.get(1).is_some() {
            code(js::group(found, 1).parse().ok())
        } else if found.get(2).is_some() {
            code(u32::from_str_radix(js::group(found, 2), 16).ok())
        } else {
            let name = js::group(found, 3).to_lowercase();
            NAMED_ENTITIES
                .iter()
                .find(|(known, _)| *known == name)
                .map_or(whole, |(_, decoded)| decoded)
                .to_owned()
        }
    })
}

struct Tag {
    name: String,
    closing: bool,
    self_closing: bool,
    /// Index just past the `>`.
    end: usize,
}

/// The tag starting at `start`, or `None` when that `<` is literal text.
fn read_tag(html: &str, start: usize) -> Option<Tag> {
    let bytes = html.as_bytes();
    let at_byte = |at: usize| bytes.get(at).copied().unwrap_or(0);
    let mut at = start + 1;
    let marker = at_byte(at);
    let skipped = |name: &str, end: usize| {
        Some(Tag {
            name: name.to_owned(),
            closing: false,
            self_closing: true,
            end,
        })
    };
    let find = |needle: &str, from: usize| html.get(from..)?.find(needle).map(|i| i + from);
    if marker == b'!' {
        if bytes[at..].starts_with(b"!--") {
            return skipped("!", find("-->", at + 3)? + 3);
        }
        return skipped("!", find(">", at)? + 1);
    }
    if marker == b'?' {
        return skipped("?", find(">", at)? + 1);
    }
    let closing = marker == b'/';
    if closing {
        at += 1;
    }
    if !at_byte(at).is_ascii_alphabetic() {
        return None;
    }
    let name_start = at;
    at += 1;
    while at_byte(at).is_ascii_alphanumeric() || b":_-".contains(&at_byte(at)) {
        at += 1;
    }
    let name = html[name_start..at].to_lowercase();
    let mut quote = 0;
    while at < bytes.len() {
        let character = bytes[at];
        at += 1;
        if quote != 0 {
            if character == quote {
                quote = 0;
            }
            continue;
        }
        match character {
            b'"' | b'\'' => quote = character,
            b'>' => {
                return Some(Tag {
                    name,
                    closing,
                    self_closing: at_byte(at - 2) == b'/',
                    end: at,
                });
            }
            // A new tag cannot start before this one ends.
            b'<' => return None,
            _ => {}
        }
    }
    None
}

/// Skips a script or style body up to its closing tag.
fn skip_raw_text(html: &str, from: usize, name: &str) -> usize {
    let mut at = from;
    while let Some(close) = html[at..].find("</").map(|i| i + at) {
        let name_end = close + 2 + name.len();
        if html
            .get(close + 2..name_end)
            .is_some_and(|found| found.to_lowercase() == name)
            && html[name_end..]
                .chars()
                .next()
                .is_none_or(|c| c == '>' || c == '/' || js::is_space(c))
        {
            return read_tag(html, close).map_or(html.len(), |tag| tag.end);
        }
        at = close + 2;
    }
    html.len()
}

/// Removes comments, script and style blocks and tags; a `<` that starts no tag stays.
pub fn strip_html(html: &str) -> String {
    let mut out = String::new();
    let mut at = 0;
    while at < html.len() {
        let Some(open) = html[at..].find('<').map(|i| i + at) else {
            out += &html[at..];
            break;
        };
        out += &html[at..open];
        let Some(tag) = read_tag(html, open) else {
            out.push('<');
            at = open + 1;
            continue;
        };
        at = tag.end;
        if !tag.closing && !tag.self_closing && (tag.name == "script" || tag.name == "style") {
            at = skip_raw_text(html, at, &tag.name);
        }
        out.push(' ');
    }
    out
}
