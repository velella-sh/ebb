//! Ported from `src/vers/deb.ts`: dpkg's `[epoch:]upstream[-revision]` ordering.

use super::errors::vers_error;
use super::{VersionScheme, cmp_digits, sign};
use crate::errors::EbbError;
use crate::purl::js_trim;
use regex::Regex;
use std::ops::Range;
use std::sync::LazyLock;

static VALID: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"^(?:([0-9]+):)?([0-9][A-Za-z0-9.+~:-]*?)(?:-([A-Za-z0-9.+~]+))?$").unwrap()
});

/// `[epoch, upstream, revision]`.
fn parse(value: &str) -> Result<[&str; 3], EbbError> {
    let invalid = || vers_error(format!("Invalid Debian version \"{value}\"."));
    let found = VALID.captures(js_trim(value)).ok_or_else(invalid)?;
    let group = |index: usize| found.get(index).map(|m| m.as_str());
    let upstream = group(2).unwrap_or_default();
    // The upstream part may contain a colon only when an epoch is present.
    if upstream.contains(':') && group(1).is_none() {
        return Err(invalid());
    }
    Ok([
        group(1).unwrap_or("0"),
        upstream,
        group(3).unwrap_or_default(),
    ])
}

/// dpkg's character order: `~` sorts before everything, even the end; letters before other symbols.
fn order(char: Option<u8>) -> i32 {
    match char {
        None => 0,
        Some(b'~') => -1,
        Some(c) if c.is_ascii_alphabetic() => i32::from(c),
        Some(c) => i32::from(c) + 256,
    }
}

fn non_digit(text: &[u8], at: usize) -> Option<u8> {
    text.get(at).copied().filter(|c| !c.is_ascii_digit())
}

fn digit_run(text: &[u8], at: &mut usize) -> Range<usize> {
    let start = *at;
    while text.get(*at).is_some_and(u8::is_ascii_digit) {
        *at += 1;
    }
    start..*at
}

fn compare_fragment(left: &str, right: &str) -> i32 {
    let (l, r) = (left.as_bytes(), right.as_bytes());
    let (mut i, mut j) = (0, 0);
    while i < l.len() || j < r.len() {
        // Non-digit prefix, compared character by character.
        while non_digit(l, i).is_some() || non_digit(r, j).is_some() {
            let (a, b) = (order(non_digit(l, i)), order(non_digit(r, j)));
            if a != b {
                return if a < b { -1 } else { 1 };
            }
            i += usize::from(non_digit(l, i).is_some());
            j += usize::from(non_digit(r, j).is_some());
        }
        // Digit run, compared numerically.
        let result = sign(cmp_digits(
            &left[digit_run(l, &mut i)],
            &right[digit_run(r, &mut j)],
        ));
        if result != 0 {
            return result;
        }
    }
    0
}

fn compare(left: &str, right: &str) -> Result<i32, EbbError> {
    let a = parse(left)?;
    let b = parse(right)?;
    Ok(match sign(cmp_digits(a[0], b[0])) {
        0 => match compare_fragment(a[1], b[1]) {
            0 => compare_fragment(a[2], b[2]),
            result => result,
        },
        result => result,
    })
}

/// Debian and Ubuntu package version ordering.
pub const DEB_SCHEME: VersionScheme = VersionScheme {
    names: &["deb"],
    compare,
};
