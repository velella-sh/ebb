//! Ported from `src/dependency-tree/semver-range.ts`.

use std::collections::HashSet;
use std::sync::LazyLock;

use regex::Regex;

use crate::purl::{js_space, js_trim};
use crate::registry::js_number;
use crate::vers::semver::{compare_strict_semver, is_valid_strict_semver};

/// Whether a registry version satisfies a range.
pub type Matcher = Box<dyn Fn(&str) -> bool>;

struct PartialVersion {
    parts: Vec<f64>,
    version: String,
    prerelease: bool,
}

fn pattern(text: &str) -> Regex {
    Regex::new(text).expect("a constant pattern")
}

fn core(version: &str) -> &str {
    let version = js_trim(version);
    let version = version.strip_prefix('v').unwrap_or(version);
    version.split(['-', '+']).next().unwrap_or_default()
}

fn prerelease(version: &str) -> bool {
    version.split('+').next().unwrap_or_default().contains('-')
}

fn numbers(version: &str) -> Vec<f64> {
    version
        .split('.')
        .map(|part| {
            if part.is_empty() {
                0.0
            } else {
                part.parse().unwrap_or(f64::NAN)
            }
        })
        .collect()
}

/// Both sides are strict semver: the candidate was filtered and the bound was built here.
fn compare(left: &str, right: &str) -> i32 {
    compare_strict_semver(left, right).unwrap_or_default()
}

fn wildcard(part: &str) -> bool {
    matches!(part, "x" | "X" | "*")
}

fn partial(text: &str, cargo: bool) -> Option<PartialVersion> {
    static PARTIAL: LazyLock<Regex> = LazyLock::new(|| {
        pattern(
            r"^(v)?(0|[1-9][0-9]*|[xX*])(?:\.(0|[1-9][0-9]*|[xX*]))?(?:\.(0|[1-9][0-9]*|[xX*]))?((?:-[0-9A-Za-z_.-]+)?(?:\+[0-9A-Za-z_.-]+)?)$",
        )
    });
    let found = PARTIAL.captures(text)?;
    if cargo && found.get(1).is_some() {
        return None;
    }
    let raw = [2, 3, 4].map(|i| found.get(i).map(|part| part.as_str()));
    let end = raw.iter().position(|part| part.is_none_or(wildcard));
    let parts: Vec<f64> = raw[..end.unwrap_or(3)]
        .iter()
        .flatten()
        .map(|part| part.parse().unwrap_or(f64::INFINITY))
        .collect();
    let suffix = found.get(5).map_or("", |part| part.as_str());
    if !suffix.is_empty() && parts.len() != 3 {
        return None;
    }
    if cargo
        && let Some(end) = end
        && raw
            .iter()
            .skip(end + 1)
            .flatten()
            .any(|part| !wildcard(part))
    {
        return None;
    }
    let part = |i: usize| js_number(parts.get(i).copied().unwrap_or(0.0));
    let version = format!("{}.{}.{}{suffix}", part(0), part(1), part(2));
    is_valid_strict_semver(&version).then(|| PartialVersion {
        parts,
        version,
        prerelease: suffix.starts_with('-'),
    })
}

fn upper(parts: &[f64], index: usize) -> String {
    let slot = |slot: usize| {
        if slot < index {
            js_number(parts[slot])
        } else if slot == index {
            js_number(parts.get(slot).copied().unwrap_or(0.0) + 1.0)
        } else {
            "0".to_owned()
        }
    };
    format!("{}.{}.{}", slot(0), slot(1), slot(2))
}

fn below(candidate: &str, ceiling: &str, exclude_prereleases: bool) -> bool {
    // A range can bump a part beyond the representable registry version domain.
    if !is_valid_strict_semver(ceiling) {
        let actual = numbers(core(candidate));
        let bound = numbers(ceiling);
        return bound
            .iter()
            .enumerate()
            .find(|(i, part)| actual.get(*i) != Some(part))
            .is_some_and(|(i, part)| actual.get(i).is_some_and(|a| a < part));
    }
    let bound = if exclude_prereleases {
        format!("{ceiling}-0")
    } else {
        ceiling.to_owned()
    };
    compare(candidate, &bound) < 0
}

fn accepts(op: &str, order: f64) -> bool {
    match op {
        "<" => order < 0.0,
        "<=" => order <= 0.0,
        ">" => order > 0.0,
        ">=" => order >= 0.0,
        _ => order == 0.0,
    }
}

fn bounded(parts: &[f64], index: usize, floor: String) -> Matcher {
    let ceiling = upper(parts, index);
    Box::new(move |candidate| compare(candidate, &floor) >= 0 && below(candidate, &ceiling, true))
}

fn comparison(op: &'static str, value: PartialVersion, cargo: bool) -> Matcher {
    let PartialVersion { parts, version, .. } = value;
    let size = parts.len();
    if size == 0 {
        return Box::new(move |_| op != "<" && op != ">");
    }
    if op == "^" || (op.is_empty() && cargo) {
        let nonzero = parts.iter().position(|part| *part != 0.0);
        let index = nonzero.unwrap_or(size - 1);
        let floor = if cargo && size < 3 {
            format!("{version}-0")
        } else {
            version
        };
        return bounded(&parts, index, floor);
    }
    if op == "~" {
        let matches = bounded(&parts, 1.min(size - 1), version);
        return if cargo && size < 3 {
            Box::new(move |candidate| !prerelease(candidate) && matches(candidate))
        } else {
            matches
        };
    }
    // Cargo compares only the specified components on partial inequalities.
    if cargo && size < 3 {
        return Box::new(move |candidate| {
            let actual = numbers(core(candidate));
            let order = parts
                .iter()
                .enumerate()
                .find(|(i, part)| actual.get(*i) != Some(part))
                .map_or(0.0, |(i, part)| {
                    actual.get(i).map_or(f64::NAN, |a| a - part)
                });
            (order != 0.0 || !prerelease(candidate)) && accepts(op, order)
        });
    }
    if size == 3 {
        return Box::new(move |candidate| accepts(op, f64::from(compare(candidate, &version))));
    }
    let ceiling = upper(&parts, size - 1);
    Box::new(move |candidate| match op {
        "<" => below(candidate, &version, true),
        "<=" => below(candidate, &ceiling, true),
        ">" => !below(candidate, &ceiling, false),
        ">=" => compare(candidate, &version) >= 0,
        _ => compare(candidate, &version) >= 0 && below(candidate, &ceiling, true),
    })
}

fn operator(text: &str) -> &'static str {
    match text {
        "<=" => "<=",
        ">=" => ">=",
        "<" => "<",
        ">" => ">",
        "=" => "=",
        "^" => "^",
        "~" | "~>" => "~",
        _ => "",
    }
}

/// One `||` alternative: the prerelease cores it admits and its tests.
fn alternative(clause: &str, cargo: bool) -> Option<(HashSet<String>, Vec<Matcher>)> {
    static COMPARATOR: LazyLock<Regex> =
        LazyLock::new(|| pattern(r"^(<=|>=|~>|[=<>~^])?[\s\x{feff}]*([^\s\x{feff}]+)$"));
    static HYPHEN: LazyLock<Regex> =
        LazyLock::new(|| pattern(r"^([^\s\x{feff}]+)[\s\x{feff}]+-[\s\x{feff}]+([^\s\x{feff}]+)$"));
    static SPACED: LazyLock<Regex> = LazyLock::new(|| pattern(r"([<=>~^])[\s\x{feff}]+"));
    let hyphen = if cargo { None } else { HYPHEN.captures(clause) };
    let parts: Vec<String> = if let Some(found) = hyphen {
        vec![format!(">={}", &found[1]), format!("<={}", &found[2])]
    } else if cargo {
        clause.split(',').map(str::to_owned).collect()
    } else {
        SPACED
            .replace_all(clause, "$1")
            .split(js_space)
            .filter(|part| !part.is_empty())
            .map(str::to_owned)
            .collect()
    };
    let mut tests = Vec::new();
    let mut prereleases = HashSet::new();
    for token in &parts {
        let found = COMPARATOR.captures(js_trim(token))?;
        let text = found.get(2).map_or("", |part| part.as_str());
        let value = partial(text, cargo)?;
        let raw = found.get(1).map_or("", |part| part.as_str());
        if cargo && raw == "~>" {
            return None;
        }
        let op = operator(raw);
        let is_wildcard = core(text).contains(['x', 'X', '*']);
        if cargo
            && value.parts.is_empty()
            && (!op.is_empty() || parts.len() != 1 || text.len() != 1)
        {
            return None;
        }
        if value.prerelease {
            prereleases.insert(core(&value.version).to_owned());
        }
        let op = if cargo && is_wildcard && op.is_empty() {
            "="
        } else {
            op
        };
        tests.push(comparison(op, value, cargo));
    }
    Some((prereleases, tests))
}

/// Compiles the registry range once, before the candidate catalog is traversed.
pub fn semver_range(range: &str, cargo: bool) -> Option<Matcher> {
    let clauses: Vec<&str> = if cargo {
        vec![range]
    } else {
        range.split("||").collect()
    };
    let alternatives: Vec<_> = clauses
        .into_iter()
        .map(|clause| alternative(js_trim(clause), cargo))
        .collect::<Option<_>>()?;
    Some(Box::new(move |version| {
        alternatives.iter().any(|(prereleases, tests)| {
            (!prerelease(version) || prereleases.contains(core(version)))
                && tests.iter().all(|test| test(version))
        })
    }))
}
