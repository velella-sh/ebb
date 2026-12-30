//! Ported from `src/line-states.ts`.

use serde::Serialize;

/// Field order is the order TypeScript serializes.
#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct ReleaseLineState {
    /// Versionless package URL.
    pub purl: String,
    /// Major version, or `0.minor` below 1.0.
    pub line: String,
    /// `active`, `quiet` or `superseded`.
    pub state: String,
    /// UTC day of the newest release in the line.
    pub date: String,
    /// Registry page of that release.
    pub url: String,
    /// UTC day the state was derived.
    pub observed: String,
}

fn digits(text: &str) -> &str {
    let end = text
        .find(|c: char| !c.is_ascii_digit())
        .unwrap_or(text.len());
    &text[..end]
}

/// The release line a version belongs to: its major, or `0.minor` below 1.0.
pub fn release_line_of(version: &str) -> Option<String> {
    let rest = version.strip_prefix('v').unwrap_or(version);
    let major = digits(rest);
    if major != "0" {
        return (!major.is_empty()).then(|| major.to_owned());
    }
    let minor = rest[1..]
        .strip_prefix('.')
        .map(digits)
        .filter(|minor| !minor.is_empty());
    Some(format!("0.{}", minor.unwrap_or("0")))
}

/// An `as_of` before the observation gets no state.
pub fn check_line_state(
    rows: Option<&[ReleaseLineState]>,
    purl: Option<&str>,
    version: &str,
    as_of: Option<&str>,
) -> Option<ReleaseLineState> {
    let line = release_line_of(version)?;
    // shortcut: linear search per check; index by purl if callers pass a whole registry to many checks.
    let row = rows?
        .iter()
        .find(|row| Some(row.purl.as_str()) == purl && row.line == line)?;
    match as_of {
        Some(as_of) if !as_of.is_empty() && row.observed.as_str() > as_of => None,
        _ => Some(row.clone()),
    }
}
