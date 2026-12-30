//! Ported from `src/rule-match.ts`, plus the rule the check engine passes around.

use std::ops::Deref;
use std::sync::{Arc, OnceLock};

use serde_json::Value;

use crate::confidence::confidence_of;
use crate::errors::{EbbError, EbbErrorCode};
use crate::purl::js_trim;
use crate::types::registry::RegistryRule;
use crate::types::registry::RuleConfidence;
use crate::vers::covers::covers_after;
use crate::vers::errors::vers_error;
use crate::vers::semver::semver_release;
use crate::vers::{
    VersRange, parse_vers_lenient, validate_vers_versions, vers_contains, version_scheme,
};

/// One rule: the typed form, the JSON as the registry file wrote it (the key order of the output), and its
/// range, parsed once as TypeScript caches it on the rule object.
#[derive(Debug)]
pub struct Rule {
    pub typed: RegistryRule,
    pub raw: Value,
    range: OnceLock<VersRange>,
    confidence: OnceLock<RuleConfidence>,
}

impl Deref for Rule {
    type Target = RegistryRule;

    fn deref(&self) -> &RegistryRule {
        &self.typed
    }
}

impl Rule {
    pub fn new(typed: RegistryRule, raw: Value) -> Arc<Self> {
        Arc::new(Self {
            typed,
            raw,
            range: OnceLock::new(),
            confidence: OnceLock::new(),
        })
    }

    /// A rule the caller supplies.
    pub fn from_value(raw: &Value) -> Result<Arc<Self>, EbbError> {
        let typed = serde_json::from_value(raw.clone()).map_err(|error| {
            EbbError::plain(EbbErrorCode::Internal, format!("Invalid rule: {error}"))
        })?;
        Ok(Self::new(typed, raw.clone()))
    }

    /// [`confidence_of`] the rule, read once: it walks every recorded gate.
    pub fn confidence(&self) -> RuleConfidence {
        *self.confidence.get_or_init(|| confidence_of(&self.raw))
    }

    pub fn range(&self) -> Result<&VersRange, EbbError> {
        if let Some(range) = self.range.get() {
            return Ok(range);
        }
        let parsed = parse_vers_lenient(&self.typed.vers)?;
        Ok(self.range.get_or_init(|| parsed))
    }
}

/// Schemes whose versions keep `+`, `~`, and epochs that [`normalize_version_input`] would remove.
pub(crate) const RAW_VERSION_SCHEMES: [&str; 5] = ["pypi", "deb", "rpm", "apk", "lexicographic"];

fn trim_version_prefix(version: &str) -> &str {
    let value = js_trim(version);
    value.strip_prefix(['v', 'V']).unwrap_or(value)
}

/// Trims whitespace, drops a leading `v`, and strips build metadata.
pub fn normalize_version_input(version: &str) -> String {
    let value = trim_version_prefix(version);
    value
        .split_once('+')
        .map_or(value, |(release, _)| release)
        .to_owned()
}

pub fn rule_version_text<'a>(
    scheme: &str,
    version: &'a str,
    normalized_version: &'a str,
) -> &'a str {
    if scheme == "maven" {
        trim_version_prefix(version)
    } else if RAW_VERSION_SCHEMES.contains(&scheme) {
        version
    } else {
        normalized_version
    }
}

/// Match with the rule's scheme, retaining significant PEP 440 local labels and distro revisions.
pub fn rule_matches_version(
    rule: &Rule,
    version: &str,
    normalized_version: &str,
) -> Result<bool, EbbError> {
    let range = rule.range()?;
    vers_contains(
        range,
        rule_version_text(&range.scheme, version, normalized_version),
    )
}

/// One cell of the version line: a point, or the open gap after a boundary (`None` is before the first).
#[derive(Clone, Debug, PartialEq)]
pub enum Cell {
    Point(String),
    After(Option<String>),
}

impl Cell {
    /// Whether `range` covers the cell, ordered by the scheme of `declared`.
    pub fn contained(&self, range: &VersRange, declared: &VersRange) -> Result<bool, EbbError> {
        match self {
            Cell::Point(version) => vers_contains(range, version),
            Cell::After(boundary) => covers_after(
                range,
                version_scheme(&declared.scheme)?.compare,
                boundary.as_deref(),
            ),
        }
    }
}

/// Splits the version line at every constraint of `bounds` and keeps the cells of `declared`.
pub fn range_cells(declared: &VersRange, bounds: &[&VersRange]) -> Result<Vec<Cell>, EbbError> {
    let compare = version_scheme(&declared.scheme)?.compare;
    let boundaries: Vec<&str> = bounds
        .iter()
        .flat_map(|range| range.constraints.iter().map(|c| c.version.as_str()))
        .collect();
    // npm picks a prerelease only when the declared range names a prerelease of the same major.minor.patch.
    // shortcut: judged over the whole range, not per `||` set, which VERS does not keep.
    let npm = declared.scheme.to_lowercase() == "npm";
    let mut named = Vec::new();
    if npm {
        for constraint in &declared.constraints {
            let release = semver_release(&constraint.version)?;
            if release.pre {
                named.push(release.release);
            }
        }
    }
    let mut cells = vec![Cell::After(None)];
    for boundary in &boundaries {
        let point = !npm || {
            let found = semver_release(boundary)?;
            !found.pre || named.contains(&found.release)
        };
        if point {
            cells.push(Cell::Point((*boundary).to_owned()));
        }
        let gap = !npm || {
            let next = semver_release(boundary)?.next;
            let mut stable = true;
            for other in &boundaries {
                if compare(other, boundary)? > 0 && compare(other, &next)? <= 0 {
                    stable = false;
                    break;
                }
            }
            stable || named.contains(&next)
        };
        if gap {
            cells.push(Cell::After(Some((*boundary).to_owned())));
        }
    }
    let mut kept = Vec::new();
    for cell in cells {
        if cell.contained(declared, declared)? {
            kept.push(cell);
        }
    }
    Ok(kept)
}

/// Whether one rule covers a version, normalised as `check` does. Reads no data.
pub fn rule_covers(rule: &Rule, version: &str) -> Result<bool, EbbError> {
    let normalised = normalize_version_input(version);
    if normalised.is_empty() {
        return Err(vers_error(format!("Invalid version \"{version}\".")));
    }
    let purl = rule.purl.to_lowercase();
    if normalised.len() == 40
        && normalised.bytes().all(|b| b.is_ascii_hexdigit())
        && (purl.starts_with("pkg:github/") || purl.starts_with("pkg:githubactions/"))
    {
        return Err(vers_error(format!(
            "Resolve commit SHA \"{normalised}\" to a release version first."
        )));
    }
    rule_matches_version(rule, version, &normalised)
}

/// How much of a declared VERS range one rule covers, as `checkRange` answers for that rule alone.
pub fn rule_covers_range(rule: &Rule, range: &str) -> Result<&'static str, EbbError> {
    let declared = parse_vers_lenient(range)?;
    validate_vers_versions(&declared)?;
    let compiled = rule.range()?;
    let comparable = compiled.all
        || version_scheme(&compiled.scheme)?.names == version_scheme(&declared.scheme)?.names;
    if !comparable {
        return Ok("no-data");
    }
    let mut covered = Vec::new();
    for cell in range_cells(&declared, &[&declared, compiled])? {
        covered.push(cell.contained(compiled, &declared)?);
    }
    Ok(if !covered.contains(&true) {
        "unaffected"
    } else if covered.iter().all(|c| *c) {
        "affected"
    } else {
        "partly-affected"
    })
}
