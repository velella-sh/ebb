//! Ported from `src/vers.ts`. https://github.com/package-url/vers-spec

pub mod apk;
pub mod compile;
pub mod covers;
pub mod deb;
pub mod errors;
pub mod gem;
pub mod maven;
pub mod nuget;
pub mod pep440;
pub mod rpm;
pub mod schemes;
pub mod semver;

use crate::errors::EbbError;
use crate::purl::{decode_uri_component, js_space, js_trim};
use crate::types::string_enum;
use errors::vers_error;
use serde::Serialize;
use std::cmp::Ordering;
use std::collections::HashMap;
use std::sync::{LazyLock, RwLock};

string_enum!(Comparator {
    Equal = "=", NotEqual = "!=", Less = "<", LessOrEqual = "<=",
    Greater = ">", GreaterOrEqual = ">=",
});

impl Comparator {
    fn is_lower(self) -> bool {
        matches!(self, Self::Greater | Self::GreaterOrEqual)
    }

    fn is_upper(self) -> bool {
        matches!(self, Self::Less | Self::LessOrEqual)
    }
}

#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct VersConstraint {
    pub comparator: Comparator,
    pub version: String,
}

#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct VersRange {
    pub scheme: String,
    /// Sorted by version. Empty when the range matches every version (`*`).
    pub constraints: Vec<VersConstraint>,
    pub all: bool,
}

/// Orders versions of one versioning scheme.
#[derive(Clone, Copy, Debug)]
pub struct VersionScheme {
    /// VERS scheme names this comparator serves.
    pub names: &'static [&'static str],
    /// Negative when left < right, zero when equal, positive when left > right. Errs for invalid versions.
    pub compare: fn(&str, &str) -> Result<i32, EbbError>,
}

pub(crate) fn sign(order: Ordering) -> i32 {
    order as i32
}

/// Compares two strings of ASCII digits as integers of any size (`BigInt`).
pub(crate) fn cmp_digits(left: &str, right: &str) -> Ordering {
    let left = left.trim_start_matches('0');
    let right = right.trim_start_matches('0');
    left.len().cmp(&right.len()).then_with(|| left.cmp(right))
}

static SCHEMES: LazyLock<RwLock<HashMap<String, VersionScheme>>> = LazyLock::new(|| {
    RwLock::new(
        schemes::SUPPORTED_SCHEMES
            .iter()
            .map(|(name, scheme)| ((*name).to_owned(), *scheme))
            .collect(),
    )
});

pub fn register_version_scheme(scheme: VersionScheme) {
    let mut schemes = SCHEMES.write().unwrap_or_else(|error| error.into_inner());
    for name in scheme.names {
        schemes.insert(name.to_lowercase(), scheme);
    }
}

fn find_scheme(name: &str) -> Option<VersionScheme> {
    let schemes = SCHEMES.read().unwrap_or_else(|error| error.into_inner());
    schemes.get(&name.to_lowercase()).copied()
}

pub fn version_scheme(name: &str) -> Result<VersionScheme, EbbError> {
    find_scheme(name).ok_or_else(|| vers_error(format!("Unsupported VERS scheme \"{name}\".")))
}

pub fn has_version_scheme(name: &str) -> bool {
    find_scheme(name).is_some()
}

/// `Array.prototype.sort` with a comparator that can fail: V8's run detection and binary insertion, so that the
/// first failing pair, and with it the error message, is the one JavaScript reports.
/// shortcut: V8 merges runs above 22 elements; the order is the same, only which error comes first could differ.
pub(crate) fn js_sort<T: Clone>(
    items: &mut [T],
    compare: impl Fn(&T, &T) -> Result<i32, EbbError>,
) -> Result<(), EbbError> {
    if items.len() < 2 {
        return Ok(());
    }
    let mut run = 2;
    let descending = compare(&items[1], &items[0])? < 0;
    while run < items.len() {
        if (compare(&items[run], &items[run - 1])? < 0) != descending {
            break;
        }
        run += 1;
    }
    if descending {
        items[..run].reverse();
    }
    for start in run..items.len() {
        let pivot = items[start].clone();
        let (mut left, mut right) = (0, start);
        while left < right {
            let middle = (left + right) / 2;
            if compare(&pivot, &items[middle])? < 0 {
                right = middle;
            } else {
                left = middle + 1;
            }
        }
        items[left..=start].rotate_right(1);
    }
    Ok(())
}

fn parse_constraint(raw: &str, canonical: bool) -> Result<VersConstraint, EbbError> {
    use Comparator::*;
    let mut comparator = Equal;
    let mut encoded = raw;
    for candidate in [GreaterOrEqual, LessOrEqual, NotEqual, Less, Greater] {
        if let Some(rest) = raw.strip_prefix(candidate.as_str()) {
            comparator = candidate;
            encoded = rest;
            break;
        }
    }
    if comparator == Equal && raw.starts_with('=') {
        if canonical {
            return Err(vers_error(
                "non-canonical VERS: explicit equality comparator is not permitted",
            ));
        }
        encoded = raw.trim_start_matches('=');
    }
    if !canonical {
        encoded = encoded.trim_start_matches(js_space);
    }
    if encoded.is_empty() {
        return Err(vers_error(format!(
            "Missing version in constraint \"{raw}\"."
        )));
    }
    if canonical && encoded.contains(['>', '<', '=', '!', '*']) {
        return Err(vers_error(format!(
            "non-canonical VERS: unencoded reserved character in version \"{raw}\""
        )));
    }
    if encoded.contains('*') {
        return Err(vers_error(format!(
            "\"*\" must be the only constraint: {raw}"
        )));
    }
    let Some(version) = decode_uri_component(encoded) else {
        return Err(vers_error(format!(
            "non-canonical VERS: invalid percent-encoding in version \"{raw}\""
        )));
    };
    let lowercase_hex = encoded.as_bytes().windows(3).any(|w| {
        w[0] == b'%'
            && w[1].is_ascii_hexdigit()
            && w[2].is_ascii_hexdigit()
            && (w[1].is_ascii_lowercase() || w[2].is_ascii_lowercase())
    });
    if canonical && lowercase_hex {
        return Err(vers_error(format!(
            "non-canonical VERS: percent-encoding in version is not canonical \"{raw}\""
        )));
    }
    if version.chars().any(|c| c != ' ' && js_space(c)) {
        return Err(vers_error(
            "non-canonical VERS: whitespace is not permitted",
        ));
    }
    Ok(VersConstraint {
        comparator,
        version,
    })
}

fn validate_sequence(constraints: &[VersConstraint], value: &str) -> Result<(), EbbError> {
    let without_not_equal: Vec<Comparator> = constraints
        .iter()
        .map(|constraint| constraint.comparator)
        .filter(|comparator| *comparator != Comparator::NotEqual)
        .collect();
    if without_not_equal
        .windows(2)
        .any(|pair| pair[0] == Comparator::Equal && pair[1].is_upper())
    {
        return Err(vers_error(format!(
            "Invalid VERS: an equality constraint cannot be followed by an upper bound: {value}"
        )));
    }
    let bounds: Vec<Comparator> = without_not_equal
        .into_iter()
        .filter(|comparator| *comparator != Comparator::Equal)
        .collect();
    if bounds.windows(2).any(|pair| {
        (pair[0].is_lower() && pair[1].is_lower()) || (pair[0].is_upper() && pair[1].is_upper())
    }) {
        return Err(vers_error(format!(
            "Invalid VERS: bounds must alternate between lower and upper: {value}"
        )));
    }
    Ok(())
}

fn valid_scheme(value: &str) -> bool {
    value.starts_with(|c: char| c.is_ascii_lowercase())
        && value
            .chars()
            .all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || ".+-".contains(c))
}

fn split_vers<'a>(
    text: &'a str,
    value: &str,
    canonical: bool,
) -> Result<(String, &'a str), EbbError> {
    let prefixed = if canonical {
        text.starts_with("vers:")
    } else {
        text.get(..5)
            .is_some_and(|prefix| prefix.eq_ignore_ascii_case("vers:"))
    };
    if !prefixed {
        return Err(vers_error(format!(
            "VERS must start with \"vers:\": {value}"
        )));
    }
    let Some(slash) = text.find('/') else {
        let rest = &text[5..];
        if rest.is_empty() {
            return Err(vers_error(format!("VERS is missing a scheme: {value}")));
        }
        if !valid_scheme(&rest.to_lowercase()) {
            return Err(vers_error(format!("Invalid VERS scheme \"{rest}\".")));
        }
        return Err(vers_error(format!("VERS is missing constraints: {value}")));
    };
    let raw_scheme = &text[5..slash];
    if raw_scheme.is_empty() {
        return Err(vers_error(format!("VERS is missing a scheme: {value}")));
    }
    let scheme = raw_scheme.to_lowercase();
    if !valid_scheme(&scheme) {
        return Err(vers_error(format!("Invalid VERS scheme \"{raw_scheme}\".")));
    }
    if canonical && raw_scheme != scheme {
        return Err(vers_error(format!(
            "non-canonical VERS: scheme \"{raw_scheme}\" must be lowercase"
        )));
    }
    let mut body = &text[slash + 1..];
    if !canonical {
        body = js_trim(body);
    }
    if body.is_empty() {
        return Err(vers_error(
            "non-canonical VERS: constraints must not be empty",
        ));
    }
    Ok((scheme, body))
}

fn split_pipes(body: &str, canonical: bool) -> Result<Vec<&str>, EbbError> {
    if body.starts_with('|') {
        return Err(vers_error(
            "non-canonical VERS: leading pipe is not permitted",
        ));
    }
    if body.ends_with('|') {
        return Err(vers_error(
            "non-canonical VERS: trailing pipe is not permitted",
        ));
    }
    let parts: Vec<&str> = body
        .split('|')
        .map(|part| if canonical { part } else { js_trim(part) })
        .collect();
    if parts.contains(&"") {
        return Err(vers_error(
            "non-canonical VERS: consecutive pipes are not permitted",
        ));
    }
    Ok(parts)
}

fn parse_constraints(
    scheme: &str,
    body: &str,
    value: &str,
    canonical: bool,
) -> Result<Vec<VersConstraint>, EbbError> {
    if body == "*" {
        return Ok(Vec::new());
    }
    let parts = split_pipes(body, canonical)?;
    let scheme = version_scheme(scheme)?;
    if parts.contains(&"*") {
        return Err(vers_error(format!(
            "\"*\" must be the only constraint: {value}"
        )));
    }
    let constraints = parts
        .into_iter()
        .map(|part| parse_constraint(part, canonical))
        .collect::<Result<Vec<_>, _>>()?;
    let mut order: Vec<usize> = (0..constraints.len()).collect();
    js_sort(&mut order, |&left, &right| {
        (scheme.compare)(&constraints[left].version, &constraints[right].version)
    })?;
    for pair in order.windows(2) {
        let current = &constraints[pair[1]].version;
        if (scheme.compare)(&constraints[pair[0]].version, current)? == 0 {
            return Err(vers_error(format!(
                "Invalid VERS: version \"{current}\" appears more than once: {value}"
            )));
        }
    }
    if canonical && order.iter().enumerate().any(|(at, &index)| at != index) {
        return Err(vers_error(
            "non-canonical VERS: constraints are not sorted by version",
        ));
    }
    let sorted: Vec<VersConstraint> = order
        .into_iter()
        .map(|index| constraints[index].clone())
        .collect();
    validate_sequence(&sorted, value)?;
    Ok(sorted)
}

fn parse(value: &str, canonical: bool) -> Result<VersRange, EbbError> {
    if canonical && value.chars().any(js_space) {
        return Err(vers_error(
            "non-canonical VERS: whitespace is not permitted",
        ));
    }
    let text = if canonical { value } else { js_trim(value) };
    let (scheme, body) = split_vers(text, value, canonical)?;
    Ok(VersRange {
        constraints: parse_constraints(&scheme, body, value, canonical)?,
        all: body == "*",
        scheme,
    })
}

/// Parses a VERS string in canonical form, as registry rules must be written.
pub fn parse_vers(value: &str) -> Result<VersRange, EbbError> {
    parse(value, true)
}

/// Parses a VERS string, tolerating whitespace, `=` comparators, and unsorted constraints.
pub fn parse_vers_lenient(value: &str) -> Result<VersRange, EbbError> {
    parse(value, false)
}

/// Errs when any constraint version is not a valid version of the range's scheme.
pub fn validate_vers_versions(range: &VersRange) -> Result<(), EbbError> {
    let scheme = version_scheme(&range.scheme)?;
    for constraint in &range.constraints {
        (scheme.compare)(&constraint.version, &constraint.version)?;
    }
    Ok(())
}

/// `encodeURIComponent`, then `:` literal and `!` and `*` encoded.
fn encode_version(version: &str) -> String {
    let mut out = String::with_capacity(version.len());
    for byte in version.bytes() {
        if byte.is_ascii_alphanumeric() || b"-_.~'():".contains(&byte) {
            out.push(byte as char);
        } else {
            out.push_str(&format!("%{byte:02X}"));
        }
    }
    out
}

pub fn format_vers(range: &VersRange) -> Result<String, EbbError> {
    let scheme = range.scheme.to_lowercase();
    if scheme.is_empty() {
        return Err(vers_error("VERS scheme is required."));
    }
    if !valid_scheme(&scheme) {
        return Err(vers_error(format!(
            "Invalid VERS scheme \"{}\".",
            range.scheme
        )));
    }
    if range.all {
        if !range.constraints.is_empty() {
            return Err(vers_error("\"*\" must be the only constraint"));
        }
        return Ok(format!("vers:{scheme}/*"));
    }
    if range.constraints.is_empty() {
        return Err(vers_error(
            "non-canonical VERS: constraints must not be empty",
        ));
    }
    let parts: Vec<String> = range
        .constraints
        .iter()
        .map(|constraint| {
            let comparator = match constraint.comparator {
                Comparator::Equal => "",
                other => other.as_str(),
            };
            format!("{comparator}{}", encode_version(&constraint.version))
        })
        .collect();
    Ok(format!("vers:{scheme}/{}", parts.join("|")))
}

/// The canonical form of a VERS string.
pub fn normalize_vers(value: &str) -> Result<String, EbbError> {
    format_vers(&parse_vers_lenient(value)?)
}

/// Whether `version` is inside the range, following the spec's containment procedure.
pub fn vers_contains(range: &VersRange, version: &str) -> Result<bool, EbbError> {
    use Comparator::*;
    if range.all {
        return Ok(true);
    }
    if range.constraints.is_empty() {
        return Err(vers_error(
            "non-canonical VERS: constraints must not be empty",
        ));
    }
    let scheme = version_scheme(&range.scheme)?;
    let compare_to = |constraint: &VersConstraint| (scheme.compare)(version, &constraint.version);

    for constraint in &range.constraints {
        if constraint.comparator == NotEqual && compare_to(constraint)? == 0 {
            return Ok(false);
        }
    }
    for constraint in &range.constraints {
        if matches!(constraint.comparator, Equal | LessOrEqual | GreaterOrEqual)
            && compare_to(constraint)? == 0
        {
            return Ok(true);
        }
    }
    let bounds: Vec<&VersConstraint> = range
        .constraints
        .iter()
        .filter(|constraint| !matches!(constraint.comparator, Equal | NotEqual))
        .collect();
    match bounds.as_slice() {
        [] => Ok(range
            .constraints
            .iter()
            .all(|constraint| constraint.comparator == NotEqual)),
        [bound] => {
            let order = compare_to(bound)?;
            Ok(if bound.comparator.is_upper() {
                order < 0
            } else {
                order > 0
            })
        }
        _ => {
            for (index, pair) in bounds.windows(2).enumerate() {
                let (current, next) = (pair[0], pair[1]);
                if index == 0 && current.comparator.is_upper() && compare_to(current)? < 0 {
                    return Ok(true);
                }
                if index == bounds.len() - 2 && next.comparator.is_lower() && compare_to(next)? > 0
                {
                    return Ok(true);
                }
                if current.comparator.is_lower()
                    && next.comparator.is_upper()
                    && compare_to(current)? > 0
                    && compare_to(next)? < 0
                {
                    return Ok(true);
                }
            }
            Ok(false)
        }
    }
}

/// [`vers_contains`] for a range string, parsed leniently.
pub fn vers_contains_str(range: &str, version: &str) -> Result<bool, EbbError> {
    vers_contains(&parse_vers_lenient(range)?, version)
}
