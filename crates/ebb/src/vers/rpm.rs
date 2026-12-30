//! Ported from `src/vers/rpm.ts`: `rpmvercmp()` with `[epoch:]version[-release]`.

use super::errors::vers_error;
use super::{VersionScheme, cmp_digits, sign};
use crate::errors::EbbError;
use crate::purl::js_trim;
use regex::Regex;
use std::sync::LazyLock;

static VALID: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"^(?:([0-9]+):)?([A-Za-z0-9._+~^]+?)(?:-([A-Za-z0-9._+~^]+))?$").unwrap()
});

/// `[epoch, version, release]`.
fn parse(value: &str) -> Result<[&str; 3], EbbError> {
    let found = VALID
        .captures(js_trim(value))
        .ok_or_else(|| vers_error(format!("Invalid RPM version \"{value}\".")))?;
    let group = |index: usize| found.get(index).map(|m| m.as_str());
    Ok([
        group(1).unwrap_or("0"),
        group(2).unwrap_or_default(),
        group(3).unwrap_or_default(),
    ])
}

fn separator(text: &[u8], at: usize) -> bool {
    text.get(at)
        .is_some_and(|&c| !(c.is_ascii_alphanumeric() || c == b'~' || c == b'^'))
}

/// The run of digits, or of letters, that starts at `at`.
fn run<'a>(text: &'a str, at: &mut usize, numeric: bool) -> &'a str {
    let start = *at;
    while text.as_bytes().get(*at).is_some_and(|c| {
        if numeric {
            c.is_ascii_digit()
        } else {
            c.is_ascii_alphabetic()
        }
    }) {
        *at += 1;
    }
    &text[start..*at]
}

fn rpmvercmp(left: &str, right: &str) -> i32 {
    if left == right {
        return 0;
    }
    let (l, r) = (left.as_bytes(), right.as_bytes());
    let (mut i, mut j) = (0, 0);
    while i < l.len() || j < r.len() {
        while separator(l, i) {
            i += 1;
        }
        while separator(r, j) {
            j += 1;
        }
        let (a, b) = (l.get(i), r.get(j));
        // `~` sorts before everything, including the end of the string.
        if a == Some(&b'~') || b == Some(&b'~') {
            if a != Some(&b'~') {
                return 1;
            }
            if b != Some(&b'~') {
                return -1;
            }
            i += 1;
            j += 1;
            continue;
        }
        // `^` sorts after the end of the string but before any other segment.
        if a == Some(&b'^') || b == Some(&b'^') {
            if a.is_none() {
                return -1;
            }
            if b.is_none() {
                return 1;
            }
            if a != Some(&b'^') {
                return 1;
            }
            if b != Some(&b'^') {
                return -1;
            }
            i += 1;
            j += 1;
            continue;
        }
        let (Some(a), Some(_)) = (a, b) else {
            break;
        };
        let numeric = a.is_ascii_digit();
        let x = run(left, &mut i, numeric);
        let y = run(right, &mut j, numeric);
        // The segments are of different kinds: a numeric segment is newer than an alphabetic one.
        if y.is_empty() {
            return if numeric { 1 } else { -1 };
        }
        let order = if numeric { cmp_digits(x, y) } else { x.cmp(y) };
        if order.is_ne() {
            return sign(order);
        }
    }
    match (i >= l.len(), j >= r.len()) {
        (true, true) => 0,
        (true, false) => -1,
        _ => 1,
    }
}

fn compare(left: &str, right: &str) -> Result<i32, EbbError> {
    let a = parse(left)?;
    let b = parse(right)?;
    Ok(match sign(cmp_digits(a[0], b[0])) {
        0 => match rpmvercmp(a[1], b[1]) {
            0 => rpmvercmp(a[2], b[2]),
            result => result,
        },
        result => result,
    })
}

/// RPM package version ordering (Red Hat Enterprise Linux, Fedora, SUSE).
pub const RPM_SCHEME: VersionScheme = VersionScheme {
    names: &["rpm"],
    compare,
};
