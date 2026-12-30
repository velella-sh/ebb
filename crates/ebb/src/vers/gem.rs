//! Ported from `src/vers/gem.ts`: `Gem::Version#<=>`.

use super::errors::vers_error;
use super::{VersionScheme, cmp_digits, sign};
use crate::errors::EbbError;
use crate::purl::js_trim;
use regex::Regex;
use std::cmp::Ordering;
use std::sync::LazyLock;

static VALID: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"^[0-9]+(?:\.[0-9a-zA-Z]+)*(?:-[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$").unwrap()
});
static SEGMENT: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"[0-9]+|[a-zA-Z]+").unwrap());

#[derive(PartialEq)]
enum Segment {
    /// Without leading zeros, so zero is empty.
    Number(String),
    Text(String),
}

fn zero() -> Segment {
    Segment::Number(String::new())
}

fn segments(value: &str) -> Result<Vec<Segment>, EbbError> {
    let version = js_trim(value);
    if !VALID.is_match(version) {
        return Err(vers_error(format!("Invalid RubyGems version \"{value}\".")));
    }
    let dotted = version.replace('-', ".pre.");
    Ok(SEGMENT
        .find_iter(&dotted)
        .map(|found| {
            let part = found.as_str();
            if part.starts_with(|c: char| c.is_ascii_digit()) {
                Segment::Number(part.trim_start_matches('0').to_owned())
            } else {
                Segment::Text(part.to_owned())
            }
        })
        .collect())
}

// Trailing zeros are dropped from the numeric part and from the pre-release part separately.
fn canonical(parts: &[Segment]) -> Vec<&Segment> {
    let split = parts
        .iter()
        .position(|part| matches!(part, Segment::Text(_)))
        .unwrap_or(parts.len());
    let trimmed = |list: &[Segment]| {
        list.iter()
            .rposition(|part| *part != zero())
            .map_or(0, |at| at + 1)
    };
    let (numeric, rest) = parts.split_at(split);
    numeric[..trimmed(numeric)]
        .iter()
        .chain(&rest[..trimmed(rest)])
        .collect()
}

fn compare(left: &str, right: &str) -> Result<i32, EbbError> {
    let a = segments(left)?;
    let b = segments(right)?;
    // Equality uses canonical segments; ordering uses the raw segments.
    if canonical(&a) == canonical(&b) {
        return Ok(0);
    }
    let zero = zero();
    for index in 0..a.len().max(b.len()) {
        let x = a.get(index).unwrap_or(&zero);
        let y = b.get(index).unwrap_or(&zero);
        let order = match (x, y) {
            (Segment::Number(x), Segment::Number(y)) => cmp_digits(x, y),
            (Segment::Text(x), Segment::Text(y)) => x.cmp(y),
            (Segment::Text(_), _) => Ordering::Less,
            (_, Segment::Text(_)) => Ordering::Greater,
        };
        if order.is_ne() {
            return Ok(sign(order));
        }
    }
    Ok(0)
}

/// RubyGems version ordering; a version with a letter is a pre-release and sorts before its release.
pub const GEM_SCHEME: VersionScheme = VersionScheme {
    names: &["gem"],
    compare,
};
