//! Ported from `tools/vendor-drift/content.ts`.

use crate::js::{self, re};
use crate::recording::sha256;

/// The entity set that handles spaces and punctuation in vendor date cells.
const ENTITIES: [(&str, &str); 8] = [
    ("amp", "&"),
    ("apos", "'"),
    ("gt", ">"),
    ("lt", "<"),
    ("nbsp", " "),
    ("quot", "\""),
    ("ndash", "–"),
    ("mdash", "—"),
];

/// The visible text of a page, on one line.
pub fn page_text(html: &str) -> String {
    let blank = |_: &js::Captures| " ".to_owned();
    let text = js::replace_all(re!(r"<!--[^]*?-->"), html, blank);
    let text = js::replace_all(
        re!(r"<(script|style)\b[^>]*>[^]*?</\1\b[^>]*>", "i"),
        &text,
        blank,
    );
    let text = js::replace_all(re!(r"<[^>]*>"), &text, blank);
    let text = js::replace_all(re!(r"&([a-z]+|#x[0-9a-f]+|#\d+);", "i"), &text, |found| {
        let entity = js::group(found, 0);
        let value = js::group(found, 1);
        let Some(number) = value.strip_prefix('#') else {
            let name = value.to_lowercase();
            return ENTITIES
                .iter()
                .find(|(known, _)| *known == name)
                .map_or(entity, |(_, decoded)| *decoded)
                .to_owned();
        };
        let point = match number.strip_prefix(['x', 'X']) {
            Some(hex) => u32::from_str_radix(hex, 16),
            None => number.parse(),
        };
        match point {
            // A lone surrogate cannot be held in a Rust string.
            Ok(point) if point <= 0x10_ffff => {
                char::from_u32(point).unwrap_or('\u{fffd}').to_string()
            }
            _ => entity.to_owned(),
        }
    });
    js::trim(&js::squash_space(&text)).to_owned()
}

/// Removes elements marked with a render timestamp, as the backreference pattern would.
fn drop_rendered(content: &str) -> String {
    let opening = re!(
        r"<([a-z][\w-]*)\b[^>]*\bdata-(?:rendered-at|generated-at)\b[^>]*>",
        "i"
    );
    let mut out = String::new();
    let mut kept = 0;
    let mut from = 0;
    while let Ok(Some(found)) = opening.captures_from_pos(content, from) {
        let (Some(all), Some(name)) = (found.get(0), found.get(1)) else {
            break;
        };
        let tag = name.as_str();
        // The name may give up trailing `-part`s, as the backtracking pattern does.
        let ends = std::iter::once(tag.len())
            .chain(tag.rmatch_indices('-').map(|(at, _)| at))
            .filter(|&at| !tag[..at].ends_with('-'));
        let closing = ends
            .filter_map(|at| {
                let close = js::known(&format!(r"</{}\s*>", &tag[..at]), "i");
                close
                    .find_from_pos(content, all.end())
                    .ok()
                    .flatten()
                    .map(|m| m.end())
            })
            .next();
        match closing {
            Some(end) => {
                out += &content[kept..all.start()];
                out.push(' ');
                kept = end;
                from = end;
            }
            None => from = all.start() + 1,
        }
    }
    out + &content[kept..]
}

/// Fingerprint of the human-visible evidence, without marked render timestamps.
pub fn content_fingerprint(content: &str) -> String {
    let text = page_text(&drop_rendered(content));
    let stamp = re!(
        r"\b(?:page rendered|page generated)(?: at| on)?\s+\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z\b",
        "i"
    );
    let text = js::replace_all(stamp, &text, |_| String::new());
    sha256(js::trim(&js::squash_space(&text)).as_bytes())
}
