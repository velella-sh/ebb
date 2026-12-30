//! Ported from `src/vers/semver.ts`.

use super::errors::vers_error;
use super::{VersionScheme, cmp_digits, sign};
use crate::errors::EbbError;
use crate::purl::{js_space, js_trim};
use regex::Regex;
use serde::Serialize;
use std::cmp::Ordering;
use std::sync::LazyLock;

const MAX_LENGTH: usize = 256;
const MAX_SAFE_INTEGER: u64 = (1 << 53) - 1;

static CORE: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"^([0-9]+)\.([0-9]+)\.([0-9]+)([^\n\r\x{2028}\x{2029}]*)$").unwrap()
});
static SHORT: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"^v?([0-9]+)(?:\.([0-9]+))?(-[0-9A-Za-z.-]+)?$").unwrap());

enum Identifier {
    Number(String),
    Text(String),
}

struct Semver {
    core: [u64; 3],
    prerelease: Vec<Identifier>,
}

fn all_digits(value: &str) -> bool {
    !value.is_empty() && value.bytes().all(|b| b.is_ascii_digit())
}

fn identifier_chars(value: &str) -> bool {
    !value.is_empty()
        && value
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'-')
}

fn core_number(raw: &str, strict: bool) -> Option<u64> {
    if strict && raw.len() > 1 && raw.starts_with('0') {
        return None;
    }
    raw.parse()
        .ok()
        .filter(|number| *number <= MAX_SAFE_INTEGER)
}

fn parse_prerelease(raw: &str, strict: bool, had_hyphen: bool) -> Option<Vec<Identifier>> {
    if raw.is_empty() {
        return None;
    }
    let parts: Vec<&str> = raw.split('.').collect();
    if !strict && !had_hyphen {
        // Without a hyphen (e.g. "1.2.3alpha1"), the first segment cannot start with digits or ".".
        let first = parts[0];
        let allowed = |c: char| c.is_ascii_alphabetic() || (c == '-' && raw.starts_with('-'));
        if !first.starts_with(allowed) || !identifier_chars(first) {
            return None;
        }
    }
    parts
        .into_iter()
        .map(|part| {
            if !identifier_chars(part) {
                None
            } else if !all_digits(part) {
                Some(Identifier::Text(part.to_owned()))
            } else if strict && part.len() > 1 && part.starts_with('0') {
                None
            } else {
                Some(Identifier::Number(part.to_owned()))
            }
        })
        .collect()
}

fn parse_parts(value: &str, strict: bool) -> Option<Semver> {
    if value.encode_utf16().count() > MAX_LENGTH {
        return None;
    }
    let mut rest = js_trim(value);
    rest = if strict {
        rest.strip_prefix('v').unwrap_or(rest)
    } else {
        rest.trim_start_matches(|c| c == 'v' || c == '=' || js_space(c))
    };
    if let Some((before, build)) = rest.split_once('+') {
        if !build.split('.').all(identifier_chars) {
            return None;
        }
        rest = before;
    }
    let found = CORE.captures(rest)?;
    let core = [
        core_number(&found[1], strict)?,
        core_number(&found[2], strict)?,
        core_number(&found[3], strict)?,
    ];
    let tail = found.get(4).map_or("", |m| m.as_str());
    let prerelease = if tail.is_empty() {
        Vec::new()
    } else if strict {
        parse_prerelease(tail.strip_prefix('-')?, true, true)?
    } else {
        match tail.strip_prefix('-') {
            Some(after) if !after.is_empty() && !after.starts_with('.') => {
                parse_prerelease(after, false, true)?
            }
            _ => parse_prerelease(tail, false, false)?,
        }
    };
    Some(Semver { core, prerelease })
}

fn compare_identifiers(left: &Identifier, right: &Identifier) -> Ordering {
    use Identifier::*;
    match (left, right) {
        (Number(a), Number(b)) => cmp_digits(a, b),
        (Number(_), Text(_)) => Ordering::Less,
        (Text(_), Number(_)) => Ordering::Greater,
        (Text(a), Text(b)) => a.cmp(b),
    }
}

fn compare_parsed(left: &Semver, right: &Semver) -> i32 {
    let order = left.core.cmp(&right.core).then_with(|| {
        let (a, b) = (&left.prerelease, &right.prerelease);
        match (a.is_empty(), b.is_empty()) {
            (true, true) => Ordering::Equal,
            (true, false) => Ordering::Greater,
            (false, true) => Ordering::Less,
            (false, false) => a
                .iter()
                .zip(b)
                .map(|(x, y)| compare_identifiers(x, y))
                .find(|order| order.is_ne())
                .unwrap_or_else(|| a.len().cmp(&b.len())),
        }
    });
    sign(order)
}

fn invalid(value: &str) -> EbbError {
    vers_error(format!("Invalid semver version \"{value}\"."))
}

fn parse_for_scheme(value: &str) -> Result<Semver, EbbError> {
    if let Some(parsed) = parse_parts(value, false) {
        return Ok(parsed);
    }
    // Composer and Go-style short versions: 1, 1.2, v1.2 (optionally with a pre-release).
    SHORT
        .captures(value)
        .and_then(|short| {
            let group = |index: usize| short.get(index).map(|m| m.as_str());
            let padded = format!(
                "{}.{}.0{}",
                &short[1],
                group(2).unwrap_or("0"),
                group(3).unwrap_or_default()
            );
            parse_parts(&padded, false)
        })
        .ok_or_else(|| invalid(value))
}

#[derive(Debug, PartialEq, Serialize)]
pub struct SemverRelease {
    pub pre: bool,
    pub release: String,
    pub next: String,
}

/// The release a version belongs to, and the first stable version above it.
pub fn semver_release(version: &str) -> Result<SemverRelease, EbbError> {
    let parsed = parse_for_scheme(version)?;
    let [major, minor, patch] = parsed.core;
    let pre = !parsed.prerelease.is_empty();
    let release = format!("{major}.{minor}.{patch}");
    let next = if pre {
        release.clone()
    } else {
        format!("{major}.{minor}.{}", patch + 1)
    };
    Ok(SemverRelease { pre, release, next })
}

/// Validates strict SemVer 2.0.0 syntax.
pub fn is_valid_strict_semver(value: &str) -> bool {
    parse_parts(value, true).is_some()
}

/// Compares two strict SemVer 2.0.0 versions; build metadata does not affect precedence.
pub fn compare_strict_semver(left: &str, right: &str) -> Result<i32, EbbError> {
    let parse = |value: &str| parse_parts(value, true).ok_or_else(|| invalid(value));
    Ok(compare_parsed(&parse(left)?, &parse(right)?))
}

fn compare(left: &str, right: &str) -> Result<i32, EbbError> {
    Ok(compare_parsed(
        &parse_for_scheme(left)?,
        &parse_for_scheme(right)?,
    ))
}

/// Semantic Versioning 2.0 ordering for npm, cargo, golang, composer, and generic semver ranges.
pub const SEMVER_SCHEME: VersionScheme = VersionScheme {
    names: &["semver", "npm", "cargo", "golang", "composer"],
    compare,
};
