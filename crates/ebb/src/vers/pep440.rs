//! Ported from `src/vers/pep440.ts`.

use super::errors::vers_error;
use super::{VersionScheme, sign};
use crate::errors::EbbError;
use crate::purl::{js_space, js_trim};
use regex::Regex;
use std::cmp::Ordering;
use std::sync::LazyLock;

// PEP 440 version pattern, as used by the reference `packaging` implementation. Matched against trimmed text.
static PATTERN: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(concat!(
        r"(?i-u)^v?",
        r"(?:(?P<epoch>[0-9]+)!)?",
        r"(?P<release>[0-9]+(?:\.[0-9]+)*)",
        r"(?P<pre>[-_.]?(?P<preL>alpha|a|beta|b|preview|pre|c|rc)[-_.]?(?P<preN>[0-9]+)?)?",
        r"(?P<post>(?:-(?P<postN1>[0-9]+))|(?:[-_.]?(?P<postL>post|rev|r)[-_.]?(?P<postN2>[0-9]+)?))?",
        r"(?P<dev>[-_.]?(?P<devL>dev)[-_.]?(?P<devN>[0-9]+)?)?",
        r"(?:\+(?P<local>[a-z0-9]+(?:[-_.][a-z0-9]+)*))?$",
    ))
    .unwrap()
});
static WILDCARD: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"(?i-u)^v?(?:[0-9]+!)?[0-9]+(?:\.[0-9]+)*\.\*$").unwrap());

#[derive(Clone, Debug)]
enum Pre {
    Number(f64),
    Letter(f64, f64),
}

#[derive(Clone, Debug)]
enum Local {
    Number(f64),
    Text(String),
}

#[derive(Clone, Debug)]
struct Key {
    epoch: f64,
    /// Release segments as written, before trailing zeros are dropped.
    written: Vec<f64>,
    release: Vec<f64>,
    pre: Pre,
    post: f64,
    dev: f64,
    local: Option<Vec<Local>>,
    is_pre: bool,
    is_post: bool,
}

/// `Number()` of a run of digits.
fn number(digits: &str) -> f64 {
    digits.parse().unwrap_or(f64::INFINITY)
}

fn key(value: &str) -> Result<Key, EbbError> {
    let Some(found) = PATTERN.captures(js_trim(value)) else {
        return Err(vers_error(format!("Invalid PEP 440 version \"{value}\".")));
    };
    let group = |name: &str| found.name(name).map(|m| m.as_str());
    let written: Vec<f64> = found["release"].split('.').map(number).collect();
    let mut release = written.clone();
    while release.len() > 1 && release.last() == Some(&0.0) {
        release.pop();
    }
    let has_pre = group("preL").is_some();
    let has_post = group("post").is_some();
    let has_dev = group("devL").is_some();
    let pre = match group("preL") {
        Some(letter) => {
            let order = match letter.to_lowercase().as_str() {
                "a" | "alpha" => 0.0,
                "b" | "beta" => 1.0,
                _ => 2.0,
            };
            Pre::Letter(order, group("preN").map_or(0.0, number))
        }
        None if !has_post && has_dev => Pre::Number(f64::NEG_INFINITY),
        None => Pre::Number(f64::INFINITY),
    };
    Ok(Key {
        epoch: group("epoch").map_or(0.0, number),
        written,
        release,
        pre,
        post: if has_post {
            group("postN1").or(group("postN2")).map_or(0.0, number)
        } else {
            f64::NEG_INFINITY
        },
        dev: if has_dev {
            group("devN").map_or(0.0, number)
        } else {
            f64::INFINITY
        },
        local: group("local").map(|local| {
            local
                .to_lowercase()
                .split(['-', '_', '.'])
                .map(|segment| {
                    if segment.bytes().all(|b| b.is_ascii_digit()) {
                        Local::Number(number(segment))
                    } else {
                        Local::Text(segment.to_owned())
                    }
                })
                .collect()
        }),
        is_pre: has_pre || has_dev,
        is_post: has_post,
    })
}

fn compare_numbers(left: f64, right: f64) -> Ordering {
    left.partial_cmp(&right).unwrap_or(Ordering::Equal)
}

fn compare_release(left: &[f64], right: &[f64]) -> Ordering {
    (0..left.len().max(right.len()))
        .map(|index| {
            compare_numbers(
                left.get(index).copied().unwrap_or(0.0),
                right.get(index).copied().unwrap_or(0.0),
            )
        })
        .find(|order| order.is_ne())
        .unwrap_or(Ordering::Equal)
}

fn compare_pre(left: &Pre, right: &Pre) -> Ordering {
    match (left, right) {
        (Pre::Letter(a, b), Pre::Letter(c, d)) => {
            compare_numbers(*a, *c).then_with(|| compare_numbers(*b, *d))
        }
        _ => {
            let number = |pre: &Pre| match pre {
                Pre::Number(value) => *value,
                Pre::Letter(..) => 0.0,
            };
            compare_numbers(number(left), number(right))
        }
    }
}

// Numeric segments sort after alphanumeric ones; a label that runs out first sorts first.
fn compare_local(left: Option<&[Local]>, right: Option<&[Local]>) -> Ordering {
    let (Some(a), Some(b)) = (left, right) else {
        return left.is_some().cmp(&right.is_some());
    };
    a.iter()
        .zip(b)
        .map(|pair| match pair {
            (Local::Number(x), Local::Number(y)) => compare_numbers(*x, *y),
            (Local::Number(_), _) => Ordering::Greater,
            (_, Local::Number(_)) => Ordering::Less,
            (Local::Text(x), Local::Text(y)) => x.cmp(y),
        })
        .find(|order| order.is_ne())
        .unwrap_or_else(|| a.len().cmp(&b.len()))
}

fn compare_public(a: &Key, b: &Key) -> Ordering {
    compare_numbers(a.epoch, b.epoch)
        .then_with(|| compare_release(&a.release, &b.release))
        .then_with(|| compare_pre(&a.pre, &b.pre))
        .then_with(|| compare_numbers(a.post, b.post))
        .then_with(|| compare_numbers(a.dev, b.dev))
}

fn compare_keys(a: &Key, b: &Key) -> Ordering {
    compare_public(a, b).then_with(|| compare_local(a.local.as_deref(), b.local.as_deref()))
}

/// `compareKeys(withoutLocal(a), b)`.
fn compare_without_local(a: &Key, b: &Key) -> Ordering {
    compare_public(a, b).then_with(|| compare_local(None, b.local.as_deref()))
}

fn compare(left: &str, right: &str) -> Result<i32, EbbError> {
    Ok(sign(compare_keys(&key(left)?, &key(right)?)))
}

/// PEP 440 ordering for Python packages and runtimes.
pub const PEP440_SCHEME: VersionScheme = VersionScheme {
    names: &["pypi"],
    compare,
};

#[derive(Clone, Debug)]
struct Specifier {
    operator: &'static str,
    /// The operand as written, without a trailing `.*`.
    operand: String,
    wildcard: bool,
}

fn parse_specifier(text: &str) -> Result<Specifier, EbbError> {
    let text = js_trim(text);
    let invalid = || vers_error(format!("Invalid PEP 440 specifier \"{text}\"."));
    // In the order of the pattern's alternatives; a shorter one is tried when nothing follows a longer one.
    let (operator, operand) = ["===", "~=", "==", "!=", "<=", ">=", "<", ">"]
        .into_iter()
        .find_map(|operator| {
            let operand = text.strip_prefix(operator)?.trim_start_matches(js_space);
            (!operand.is_empty()).then_some((operator, operand))
        })
        .ok_or_else(invalid)?;
    let specifier = |operand: &str, wildcard| Specifier {
        operator,
        operand: operand.to_owned(),
        wildcard,
    };
    if operator == "===" {
        return Ok(specifier(operand, false));
    }
    let equality = operator == "==" || operator == "!=";
    if equality && WILDCARD.is_match(operand) {
        return Ok(specifier(&operand[..operand.len() - 2], true));
    }
    let allowed = PATTERN
        .captures(js_trim(operand))
        .is_some_and(|found| equality || found.name("local").is_none());
    if !allowed || (operator == "~=" && key(operand)?.written.len() < 2) {
        return Err(invalid());
    }
    Ok(specifier(operand, false))
}

fn same_base(left: &Key, right: &Key) -> bool {
    left.epoch == right.epoch && compare_release(&left.release, &right.release).is_eq()
}

fn same_pre(left: &Key, right: &Key) -> bool {
    compare_pre(&left.pre, &right.pre).is_eq()
}

fn prefix_matches(candidate: &Key, epoch: f64, prefix: &[f64]) -> bool {
    candidate.epoch == epoch
        && prefix.iter().enumerate().all(|(index, segment)| {
            candidate.written.get(index).copied().unwrap_or(0.0) == *segment
        })
}

// `<V` does not admit the pre-releases of a final V, nor the development releases of a post-release V.
fn in_lower_exclusion(candidate: &Key, operand: &Key) -> bool {
    if operand.is_pre || !same_base(candidate, operand) {
        return false;
    }
    !operand.is_post
        || (same_pre(candidate, operand)
            && candidate.post == operand.post
            && candidate.dev != f64::INFINITY)
}

// `>V` does not admit the post-releases or local versions of a V that is not itself a post or development
// release, and never a local version of V.
fn in_upper_exclusion(candidate: &Key, operand: &Key) -> bool {
    if candidate.local.is_some() && compare_without_local(candidate, operand).is_eq() {
        return true;
    }
    !operand.is_post
        && operand.dev == f64::INFINITY
        && same_base(candidate, operand)
        && same_pre(candidate, operand)
}

fn satisfies(candidate: &Key, spec: &Specifier) -> Result<bool, EbbError> {
    let operand = key(&spec.operand)?;
    if spec.wildcard {
        let matches = prefix_matches(candidate, operand.epoch, &operand.written);
        return Ok(matches == (spec.operator == "=="));
    }
    let equal = if operand.local.is_some() {
        compare_keys(candidate, &operand)
    } else {
        compare_without_local(candidate, &operand)
    }
    .is_eq();
    Ok(match spec.operator {
        "==" => equal,
        "!=" => !equal,
        "<=" => compare_without_local(candidate, &operand).is_le(),
        ">=" => compare_without_local(candidate, &operand).is_ge(),
        "<" => {
            compare_keys(candidate, &operand).is_lt() && !in_lower_exclusion(candidate, &operand)
        }
        ">" => {
            compare_keys(candidate, &operand).is_gt() && !in_upper_exclusion(candidate, &operand)
        }
        // "~=": at least the operand, within the same prefix after dropping its last release segment.
        _ => {
            let prefix = &operand.written[..operand.written.len() - 1];
            compare_without_local(candidate, &operand).is_ge()
                && prefix_matches(candidate, operand.epoch, prefix)
        }
    })
}

/// The resolver prefers final releases unless a specifier opts into prereleases.
pub fn pep440_prerelease(version: &str) -> Result<bool, EbbError> {
    Ok(key(version)?.is_pre)
}

/// A specifier set with its bounds parsed once.
#[derive(Debug)]
pub struct Pep440 {
    pub prereleases: bool,
    specs: Vec<Specifier>,
}

impl Pep440 {
    pub fn matches(&self, version: &str) -> Result<bool, EbbError> {
        // Only arbitrary equality can match a string that is not a version.
        let candidate = key(version).ok();
        for spec in &self.specs {
            let matched = if spec.operator == "===" {
                version.to_lowercase() == spec.operand.to_lowercase()
            } else {
                match &candidate {
                    Some(candidate) => satisfies(candidate, spec)?,
                    None => false,
                }
            };
            if !matched {
                return Ok(false);
            }
        }
        Ok(true)
    }
}

pub fn compile_pep440(specifier: &str) -> Result<Pep440, EbbError> {
    let specs = specifier
        .split(',')
        .filter(|part| !js_trim(part).is_empty())
        .map(parse_specifier)
        .collect::<Result<Vec<_>, _>>()?;
    let prereleases = specs.iter().any(|spec| {
        spec.operator != "!=" && !spec.wildcard && key(&spec.operand).is_ok_and(|key| key.is_pre)
    });
    Ok(Pep440 { prereleases, specs })
}

/// Whether a version satisfies a PEP 440 specifier set, with the semantics of Python's `packaging`.
pub fn pep440_matches(version: &str, specifier: &str) -> Result<bool, EbbError> {
    compile_pep440(specifier)?.matches(version)
}
