//! Ported from `src/vers/schemes.ts`.

use super::errors::vers_error;
use super::{VersionScheme, apk, cmp_digits, deb, gem, maven, nuget, pep440, rpm, semver, sign};
use crate::errors::EbbError;

fn intdot_segments(value: &str) -> Result<Vec<&str>, EbbError> {
    let end = value
        .find(|c: char| !(c.is_ascii_digit() || c == '.'))
        .unwrap_or(value.len());
    let prefix = &value[..end];
    if !prefix.starts_with(|c: char| c.is_ascii_digit()) {
        return Err(vers_error(format!("Invalid intdot version \"{value}\".")));
    }
    Ok(prefix.split('.').filter(|part| !part.is_empty()).collect())
}

fn intdot(left: &str, right: &str) -> Result<i32, EbbError> {
    let a = intdot_segments(left)?;
    let b = intdot_segments(right)?;
    for index in 0..a.len().max(b.len()) {
        let order = cmp_digits(a.get(index).unwrap_or(&"0"), b.get(index).unwrap_or(&"0"));
        if order.is_ne() {
            return Ok(sign(order));
        }
    }
    Ok(0)
}

/// Returns the difference of the first differing code points, as TypeScript does.
fn lexicographic(left: &str, right: &str) -> Result<i32, EbbError> {
    let mut others = right.chars();
    for character in left.chars() {
        let Some(other) = others.next() else {
            return Ok(1);
        };
        if character != other {
            return Ok(character as i32 - other as i32);
        }
    }
    Ok(if others.next().is_none() { 0 } else { -1 })
}

pub const INTDOT_SCHEME: VersionScheme = VersionScheme {
    names: &["intdot"],
    compare: intdot,
};

const LEXICOGRAPHIC_SCHEME: VersionScheme = VersionScheme {
    names: &["lexicographic"],
    compare: lexicographic,
};

/// All VERS schemes supported by Ebb, keyed by canonical scheme name.
pub const SUPPORTED_SCHEMES: [(&str, VersionScheme); 14] = [
    ("intdot", INTDOT_SCHEME),
    ("lexicographic", LEXICOGRAPHIC_SCHEME),
    ("semver", semver::SEMVER_SCHEME),
    ("npm", semver::SEMVER_SCHEME),
    ("cargo", semver::SEMVER_SCHEME),
    ("golang", semver::SEMVER_SCHEME),
    ("composer", semver::SEMVER_SCHEME),
    ("pypi", pep440::PEP440_SCHEME),
    ("maven", maven::MAVEN_SCHEME),
    ("nuget", nuget::NUGET_SCHEME),
    ("gem", gem::GEM_SCHEME),
    ("deb", deb::DEB_SCHEME),
    ("rpm", rpm::RPM_SCHEME),
    ("apk", apk::APK_SCHEME),
];
