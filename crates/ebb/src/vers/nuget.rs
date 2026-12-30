//! Ported from `src/vers/nuget.ts`.

use super::errors::vers_error;
use super::{VersionScheme, cmp_digits, sign};
use crate::errors::EbbError;
use crate::purl::js_trim;
use regex::Regex;
use std::cmp::Ordering;
use std::sync::LazyLock;

static PATTERN: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(concat!(
        r"^v?([0-9]+)(?:\.([0-9]+))?(?:\.([0-9]+))?(?:\.([0-9]+))?",
        r"(?:-([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?(?:\+[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$",
    ))
    .unwrap()
});

fn parse(value: &str) -> Result<([&str; 4], Vec<&str>), EbbError> {
    let found = PATTERN
        .captures(js_trim(value))
        .ok_or_else(|| vers_error(format!("Invalid NuGet version \"{value}\".")))?;
    let group = |index: usize| found.get(index).map(|m| m.as_str());
    let numbers = [1, 2, 3, 4].map(|index| group(index).unwrap_or("0"));
    let release = group(5).map_or_else(Vec::new, |release| release.split('.').collect());
    Ok((numbers, release))
}

fn compare_identifier(left: &str, right: &str) -> Ordering {
    let numeric = |value: &str| value.bytes().all(|b| b.is_ascii_digit());
    match (numeric(left), numeric(right)) {
        (true, true) => cmp_digits(left, right),
        (true, false) => Ordering::Less,
        (false, true) => Ordering::Greater,
        (false, false) => left.to_lowercase().cmp(&right.to_lowercase()),
    }
}

fn compare(left: &str, right: &str) -> Result<i32, EbbError> {
    let (a_numbers, a) = parse(left)?;
    let (b_numbers, b) = parse(right)?;
    let order = a_numbers
        .iter()
        .zip(b_numbers)
        .map(|(x, y)| cmp_digits(x, y))
        .find(|order| order.is_ne())
        .unwrap_or_else(|| {
            if a.is_empty() || b.is_empty() {
                return a.is_empty().cmp(&b.is_empty());
            }
            a.iter()
                .zip(&b)
                .map(|(x, y)| compare_identifier(x, y))
                .find(|order| order.is_ne())
                .unwrap_or_else(|| a.len().cmp(&b.len()))
        });
    Ok(sign(order))
}

/// NuGet ordering: four numeric parts, SemVer pre-release rules, case-insensitive labels, metadata ignored.
pub const NUGET_SCHEME: VersionScheme = VersionScheme {
    names: &["nuget"],
    compare,
};
