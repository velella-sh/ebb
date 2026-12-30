//! Ported from `src/rule-versions.ts`.

use std::sync::LazyLock;

use regex::Regex;

use crate::errors::EbbError;
use crate::registry::js_number;
use crate::vers::{
    Comparator, VersConstraint, parse_vers, parse_vers_lenient, vers_contains, version_scheme,
};

/// The release line a range names.
#[derive(Clone, Debug, PartialEq)]
pub struct ReleaseLineBounds {
    /// `20.x`, `3.11`, or `*` when the range is every version.
    pub id: String,
    pub lower: String,
    pub scheme: String,
}

/// `/^\d+(?:\.\d+)*$/`, then `Number` of each part.
fn numeric_parts(version: &str) -> Option<Vec<f64>> {
    version
        .split('.')
        .map(|part| {
            let digits = !part.is_empty() && part.bytes().all(|b| b.is_ascii_digit());
            digits.then(|| part.parse().ok()).flatten()
        })
        .collect()
}

pub fn release_line_from_vers(
    vers: &str,
    publisher_release_bounds: bool,
) -> Result<Option<ReleaseLineBounds>, EbbError> {
    let parsed = parse_vers(vers)?;
    if parsed.all {
        return Ok(Some(ReleaseLineBounds {
            id: "*".to_owned(),
            lower: "*".to_owned(),
            scheme: parsed.scheme,
        }));
    }
    let [first, second] = parsed.constraints.as_slice() else {
        return Ok(None);
    };
    if first.comparator != Comparator::GreaterOrEqual || second.comparator != Comparator::Less {
        return Ok(None);
    }
    let scheme = version_scheme(&parsed.scheme)?;
    if (scheme.compare)(&first.version, &second.version)? >= 0 {
        return Ok(None);
    }
    // The developer tool importer uses minimum-prerelease upper bounds and stable-tag lower bounds.
    let publisher =
        publisher_release_bounds && (parsed.scheme == "semver" || parsed.scheme == "composer");
    let mut lower_version = first.version.as_str();
    let mut upper_version = second.version.as_str();
    if publisher {
        if upper_version.ends_with("-0") {
            lower_version = lower_version
                .strip_suffix("-stable")
                .unwrap_or(lower_version);
        }
        upper_version = upper_version.strip_suffix("-0").unwrap_or(upper_version);
    }
    let (Some(mut lower), Some(mut upper)) =
        (numeric_parts(lower_version), numeric_parts(upper_version))
    else {
        return Ok(None);
    };
    let width = lower.len().max(upper.len());
    lower.resize(width, 0.0);
    upper.resize(width, 0.0);
    // One release line is a step of exactly 1 on a single component, with every later component at 0.
    let Some(index) = (0..width).find(|part| lower[*part] != upper[*part]) else {
        return Ok(None);
    };
    if upper[index] != lower[index] + 1.0
        || (index + 1..width).any(|part| lower[part] != 0.0 || upper[part] != 0.0)
    {
        return Ok(None);
    }
    let id = if index == 0 {
        format!("{}.x", js_number(lower[0]))
    } else if publisher_release_bounds && parsed.scheme == "intdot" {
        let parts: Vec<&str> = first.version.split('.').take(index + 1).collect();
        parts.join(".")
    } else {
        let parts: Vec<String> = lower[..=index].iter().map(|n| js_number(*n)).collect();
        parts.join(".")
    };
    Ok(Some(ReleaseLineBounds {
        id,
        lower: first.version.clone(),
        scheme: parsed.scheme,
    }))
}

/// `v1beta2` is `1.0.0-beta.2`.
pub fn kubernetes_rule_version(version: &str) -> Option<String> {
    static API: LazyLock<Regex> = LazyLock::new(|| {
        Regex::new(r"^v([1-9][0-9]{0,5})(?:(alpha|beta)([1-9][0-9]{0,5}))?$")
            .expect("a constant pattern")
    });
    let found = API.captures(version)?;
    Some(match found.get(2) {
        Some(stage) => format!("{}.0.0-{}.{}", &found[1], stage.as_str(), &found[3]),
        None => format!("{}.0.0", &found[1]),
    })
}

/// A JDK feature release: `22` is `22.0.0`.
pub fn jdk_rule_version(major: f64) -> String {
    format!("{}.0.0", js_number(major))
}

fn is_lower(constraint: &&VersConstraint) -> bool {
    matches!(
        constraint.comparator,
        Comparator::Greater | Comparator::GreaterOrEqual
    )
}

fn is_upper(constraint: &&VersConstraint) -> bool {
    matches!(
        constraint.comparator,
        Comparator::Less | Comparator::LessOrEqual
    )
}

/// Coverage requires one interval that contains the entire expected release line.
pub fn rule_covers_line_range(rule_vers: &str, line_vers: &str) -> Result<bool, EbbError> {
    let line = parse_vers_lenient(line_vers)?;
    let rule = parse_vers_lenient(rule_vers)?;
    if line.scheme != rule.scheme {
        return Ok(false);
    }
    if rule.all {
        return Ok(true);
    }
    if line.all {
        return Ok(false);
    }
    let expected_lower: Vec<_> = line.constraints.iter().filter(is_lower).collect();
    let expected_upper: Vec<_> = line.constraints.iter().filter(is_upper).collect();
    if expected_lower.len() > 1
        || expected_upper.len() > 1
        || expected_lower.len() + expected_upper.len() != line.constraints.len()
    {
        return Ok(false);
    }
    let lower: Vec<_> = rule.constraints.iter().filter(is_lower).collect();
    let upper: Vec<_> = rule.constraints.iter().filter(is_upper).collect();
    if lower.len() > 1
        || upper.len() > 1
        || rule
            .constraints
            .iter()
            .any(|c| c.comparator == Comparator::Equal)
    {
        return Ok(false);
    }
    for constraint in &rule.constraints {
        if constraint.comparator == Comparator::NotEqual
            && vers_contains(&line, &constraint.version)?
        {
            return Ok(false);
        }
    }
    let compare = version_scheme(&line.scheme)?.compare;
    let covered = |rule: Option<&&VersConstraint>,
                   expected: Option<&&VersConstraint>,
                   exclusive: Comparator,
                   direction: i32|
     -> Result<bool, EbbError> {
        let Some(rule) = rule else { return Ok(true) };
        let Some(expected) = expected else {
            return Ok(false);
        };
        let order = compare(&rule.version, &expected.version)?;
        Ok(if order == 0 {
            rule.comparator != exclusive || expected.comparator == exclusive
        } else {
            order.signum() == direction
        })
    };
    Ok(covered(
        lower.first(),
        expected_lower.first(),
        Comparator::Greater,
        -1,
    )? && covered(upper.first(), expected_upper.first(), Comparator::Less, 1)?)
}
