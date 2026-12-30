//! Ported from `src/mcp/resources/cutoff-data.ts`. A release rewrites that file, so it is read as it stands.

use std::sync::LazyLock;

use indexmap::IndexMap;

const SOURCE: &str = include_str!("../../../embedded/src/mcp/cutoff-data.ts");

/// The string literal at the start of `text`, and what follows it.
fn literal(text: &str) -> Option<(String, &str)> {
    let mut chars = text.char_indices();
    let (_, quote) = chars.next().filter(|(_, c)| matches!(c, '"' | '\''))?;
    let mut out = String::new();
    while let Some((at, c)) = chars.next() {
        match c {
            // The values are JSON, so only quotes, backslashes and newlines are escaped.
            '\\' => out.push(match chars.next()?.1 {
                'n' => '\n',
                other => other,
            }),
            c if c == quote => return Some((out, &text[at + 1..])),
            c => out.push(c),
        }
    }
    None
}

/// `"model": "<json>",` entries of the one object in the file.
fn entries(source: &str) -> IndexMap<String, String> {
    let mut out = IndexMap::new();
    let mut rest = source.split_once("= {").map_or("", |(_, body)| body);
    while let Some((model, after)) = literal(rest.trim_start_matches([',', ' ', '\n', '\r'])) {
        let value = after.strip_prefix(':').map(str::trim_start);
        let Some((text, after)) = value.and_then(literal) else {
            break;
        };
        out.insert(model, text);
        rest = after;
    }
    out
}

/// The digest of each model, as the JSON text the resource serves.
pub fn cutoff_data() -> &'static IndexMap<String, String> {
    static DATA: LazyLock<IndexMap<String, String>> = LazyLock::new(|| entries(SOURCE));
    &DATA
}

#[cfg(test)]
mod tests {
    #[test]
    fn every_entry_is_the_digest_of_its_model() {
        let data = super::cutoff_data();
        assert_eq!(data.len(), super::SOURCE.matches(r#"'{"model":"#).count());
        for (model, text) in data {
            let parsed: serde_json::Value = serde_json::from_str(text).unwrap();
            assert_eq!(parsed["model"], model.as_str());
        }
    }
}
