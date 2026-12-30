//! The JavaScript string and regular expression behavior the ported tools rely on.

use fancy_regex::{Regex, RegexBuilder};
use std::cmp::Ordering;

/// The characters of `\s`, for use inside a character class.
const SPACE: &str = r"\t\n\x0B\x0C\r \x{a0}\x{1680}\x{2000}-\x{200a}\x{2028}\x{2029}\x{202f}\x{205f}\x{3000}\x{feff}";
const WORD: &str = "[0-9A-Za-z_]";

pub type Captures<'t> = fancy_regex::Captures<'t, str>;

/// Rewrites a JavaScript pattern so `\s`, `\d`, `\w` and `\b` keep their meaning.
fn translate(pattern: &str) -> String {
    let mut out = String::new();
    let mut chars = pattern.chars();
    let mut in_class = false;
    while let Some(c) = chars.next() {
        match c {
            '\\' => match chars.next() {
                Some('s') => out += &format!("[{SPACE}]"),
                Some('S') => out += &format!("[^{SPACE}]"),
                Some('d') => out += "[0-9]",
                Some('D') => out += "[^0-9]",
                Some('w') => out += WORD,
                Some('b') if !in_class => {
                    out += &format!("(?:(?<={WORD})(?!{WORD})|(?<!{WORD})(?={WORD}))");
                }
                Some(other) => {
                    out.push('\\');
                    out.push(other);
                }
                None => out.push('\\'),
            },
            '[' if !in_class => {
                in_class = true;
                out.push(c);
            }
            // `[^]` is "any character" in JavaScript.
            ']' if in_class && out.ends_with("[^") => {
                out.truncate(out.len() - 2);
                out += r"[\s\S]";
                in_class = false;
            }
            // A `[` inside a class is a literal in JavaScript.
            '[' => out += r"\[",
            ']' => {
                in_class = false;
                out.push(c);
            }
            _ => out.push(c),
        }
    }
    out
}

/// A JavaScript pattern with the flags `i` and `s`, or an error for one that does not compile.
pub fn try_re(pattern: &str, flags: &str) -> Result<Regex, String> {
    RegexBuilder::new(&translate(pattern))
        .case_insensitive(flags.contains('i'))
        .dot_matches_new_line(flags.contains('s'))
        .backtrack_limit(100_000_000)
        .build()
        .map_err(|error| format!("Invalid regular expression: /{pattern}/{flags}: {error}"))
}

/// A pattern written in this crate.
pub fn known(pattern: &str, flags: &str) -> Regex {
    try_re(pattern, flags).expect("a valid pattern")
}

/// A pattern compiled once.
macro_rules! re {
    ($pattern:expr) => {
        re!($pattern, "")
    };
    ($pattern:expr, $flags:expr) => {{
        static PATTERN: std::sync::LazyLock<fancy_regex::Regex> =
            std::sync::LazyLock::new(|| $crate::js::known($pattern, $flags));
        &*PATTERN
    }};
}
pub(crate) use re;

/// Every match, in order. A match that exhausts the backtracking limit ends the list.
pub fn matches<'t>(pattern: &Regex, text: &'t str) -> Vec<Captures<'t>> {
    pattern.captures_iter(text).map_while(Result::ok).collect()
}

/// The first match.
pub fn first<'t>(pattern: &Regex, text: &'t str) -> Option<Captures<'t>> {
    pattern.captures(text).ok().flatten()
}

/// `pattern.test(text)`.
pub fn test(pattern: &Regex, text: &str) -> bool {
    pattern.is_match(text).unwrap_or(false)
}

/// The text of a capture group, empty when it took no part.
pub fn group<'t>(captures: &Captures<'t>, index: usize) -> &'t str {
    captures.get(index).map_or("", |found| found.as_str())
}

/// `text.replace(pattern, replace)` with a global pattern.
pub fn replace_all(pattern: &Regex, text: &str, replace: impl Fn(&Captures) -> String) -> String {
    let mut out = String::new();
    let mut end = 0;
    for captures in matches(pattern, text) {
        let Some(found) = captures.get(0) else {
            continue;
        };
        out += &text[end..found.start()];
        out += &replace(&captures);
        end = found.end();
    }
    out + &text[end..]
}

/// Whether `\s` matches the character.
pub fn is_space(c: char) -> bool {
    matches!(c, '\t'..='\r' | ' ' | '\u{a0}' | '\u{1680}' | '\u{2000}'..='\u{200a}'
        | '\u{2028}' | '\u{2029}' | '\u{202f}' | '\u{205f}' | '\u{3000}' | '\u{feff}')
}

/// `text.trim()`.
pub fn trim(text: &str) -> &str {
    text.trim_matches(is_space)
}

/// `text.replace(/\s+/g, " ")`.
pub fn squash_space(text: &str) -> String {
    let mut out = String::new();
    let mut space = false;
    for c in text.chars() {
        if !is_space(c) {
            out.push(c);
        } else if !space {
            out.push(' ');
        }
        space = is_space(c);
    }
    out
}

/// The order of `Array.sort()` without a comparator: UTF-16 code units.
pub fn cmp(left: &str, right: &str) -> Ordering {
    left.encode_utf16().cmp(right.encode_utf16())
}

/// `text.slice(0, units)`, never splitting a character.
pub fn prefix(text: &str, units: usize) -> &str {
    let mut used = 0;
    for (at, c) in text.char_indices() {
        used += c.len_utf16();
        if used > units {
            return &text[..at];
        }
    }
    text
}
