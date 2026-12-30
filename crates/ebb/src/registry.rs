//! Ported from `src/registry.ts`.
//!
//! Validation reads the parsed `Value`, so problems come out in TypeScript's order and words.

use std::collections::HashSet;
use std::sync::LazyLock;
use std::time::{SystemTime, UNIX_EPOCH};

use chrono::NaiveDate;
use regex::Regex;
use serde_json::{Map, Value};

use crate::data_update::unmaintained::publication_age;
use crate::errors::{EbbError, EbbErrorCode};
use crate::purl::{identity_of, js_space, js_trim, parse_purl};
use crate::rule_guards::{
    is_migration_guidance, is_usage_matcher, registry_validation_error, validate_registry,
};
use crate::types::domain::Severity;
use crate::types::registry::{LifecycleEvent, ProvenanceMethod, Registry, RegistryRule};
use crate::vers::{parse_vers, validate_vers_versions, vers_contains, version_scheme};

pub use crate::types::registry::{DEFAULT_MAX_REVIEW_AGE_DAYS, REGISTRY_V2_SCHEMA_VERSION};

/// Most serious lifecycle event first.
pub const LIFECYCLE_EVENT_PRECEDENCE: [LifecycleEvent; 7] = [
    LifecycleEvent::EndOfLife,
    LifecycleEvent::Removed,
    LifecycleEvent::EndOfSupport,
    LifecycleEvent::Deprecated,
    LifecycleEvent::ScheduledEndOfLife,
    LifecycleEvent::EndOfActiveSupport,
    LifecycleEvent::EndOfExtendedSupport,
];

const PROVENANCE_CHECK_NAMES: [&str; 13] = [
    "schema",
    "rule-cases",
    "source-reachable",
    "date-on-source",
    "archive-verified",
    "second-source",
    "vendor-drift",
    "claim-on-source",
    "purl-canonical",
    "range-sane",
    "no-conflict",
    "no-duplicate",
    "successor-valid",
];

const RULE_FIELDS: [&str; 34] = [
    "id",
    "ecosystem",
    "purl",
    "vers",
    "event",
    "title",
    "summary",
    "severity",
    "replacement",
    "replacements",
    "requires",
    "deadline",
    "releaseLineDeadlines",
    "endOfLifeMonth",
    "estimated",
    "usageScope",
    "calendarSequence",
    "releaseDate",
    "lts",
    "singleSource",
    "noDeadline",
    "noSuccessor",
    "confidence",
    "confidenceNote",
    "sources",
    "unmaintainedEvidence",
    "runtimeSupport",
    "consequences",
    "provenance",
    "migration",
    "usage",
    "renamedFrom",
    "sourceCheckedAt",
    "sourceStatus",
];

/// Version schemes each PURL type may use. Types not listed accept any registered scheme.
pub fn schemes_for_purl_type(kind: &str) -> Option<&'static [&'static str]> {
    Some(match kind {
        "npm" => &["npm", "semver"],
        "pypi" => &["pypi"],
        "golang" => &["golang", "semver"],
        "cargo" => &["cargo", "semver"],
        "maven" => &["maven"],
        "nuget" => &["nuget"],
        "gem" => &["gem"],
        "composer" => &["composer", "semver"],
        "github" => &["semver", "pypi", "gem"],
        _ => return None,
    })
}

fn pattern(source: &str) -> Regex {
    Regex::new(source).expect("a constant pattern")
}

static SLUG: LazyLock<Regex> = LazyLock::new(|| pattern("^[a-z0-9]+(?:-[a-z0-9]+)*$"));
static RULE_ID: LazyLock<Regex> = LazyLock::new(|| pattern("^[a-z0-9]+(?:[.-][a-z0-9]+)*$"));
static EXTENSION: LazyLock<Regex> = LazyLock::new(|| pattern("^x-[a-z0-9]+(?:-[a-z0-9]+)*$"));
static CHECK_TOOL_VERSION: LazyLock<Regex> = LazyLock::new(|| {
    pattern(
        r"^(?:v?[0-9]+(?:[.][0-9]+)*(?:[-+][A-Za-z0-9.-]+(?:\+[A-Za-z0-9.-]+)*)?|[0-9a-fA-F]{7,64})$",
    )
});
static MONTH: LazyLock<Regex> = LazyLock::new(|| pattern("^[0-9]{4}-(0[1-9]|1[0-2])$"));
static LINE: LazyLock<Regex> =
    LazyLock::new(|| pattern(r"^(?:0|[1-9][0-9]*)(?:\.(?:0|[1-9][0-9]*))?$"));
static REQUIREMENT: LazyLock<Regex> = LazyLock::new(|| pattern(r"^[0-9]+(?:\.[0-9]+){0,2}$"));
static VERSION_LINE: LazyLock<Regex> =
    LazyLock::new(|| pattern(r"^[vV]?(?:0+!)?([0-9]+)(?:\.([0-9]+))?"));

/// JavaScript's `String(number)`.
pub(crate) fn js_number(number: f64) -> String {
    if number == 0.0 {
        return "0".to_owned();
    }
    if number.is_nan() {
        return "NaN".to_owned();
    }
    if number.is_infinite() {
        return if number > 0.0 {
            "Infinity"
        } else {
            "-Infinity"
        }
        .to_owned();
    }
    if (1e-6..1e21).contains(&number.abs()) {
        return format!("{number}");
    }
    let text = format!("{number:e}");
    match text.split_once('e') {
        Some((mantissa, exponent)) if !exponent.starts_with('-') => {
            format!("{mantissa}e+{exponent}")
        }
        _ => text,
    }
}

/// JavaScript's `String(value)`; `None` is `undefined`.
pub(crate) fn js_string(value: Option<&Value>) -> String {
    match value {
        None => "undefined".to_owned(),
        Some(Value::Null) => "null".to_owned(),
        Some(Value::Bool(flag)) => flag.to_string(),
        Some(Value::Number(number)) => js_number(number.as_f64().unwrap_or(f64::NAN)),
        Some(Value::String(text)) => text.clone(),
        Some(Value::Array(items)) => items
            .iter()
            .map(|item| match item {
                Value::Null => String::new(),
                item => js_string(Some(item)),
            })
            .collect::<Vec<_>>()
            .join(","),
        Some(Value::Object(_)) => "[object Object]".to_owned(),
    }
}

/// `Object.entries`: array-index keys come first in numeric order, then the rest as written.
pub(crate) fn js_entries(object: &Map<String, Value>) -> Vec<(&String, &Value)> {
    let index = |key: &str| {
        key.parse::<u32>()
            .ok()
            .filter(|n| *n != u32::MAX && n.to_string() == key)
    };
    let mut entries: Vec<_> = object.iter().collect();
    entries.sort_by_key(|(key, _)| index(key).map_or((1, 0), |n| (0, n)));
    entries
}

fn non_empty(value: Option<&Value>) -> Option<&str> {
    value
        .and_then(Value::as_str)
        .filter(|text| !js_trim(text).is_empty())
}

fn is_non_empty(value: Option<&Value>) -> bool {
    non_empty(value).is_some()
}

fn text(value: Option<&Value>) -> Option<&str> {
    value.and_then(Value::as_str)
}

fn is_https(value: &str) -> bool {
    value
        .strip_prefix("https://")
        .is_some_and(|rest| !rest.is_empty() && !rest.chars().any(js_space))
}

fn whole_number(value: Option<&Value>) -> Option<f64> {
    value
        .and_then(Value::as_f64)
        .filter(|number| number.is_finite() && number.fract() == 0.0)
}

/// iCalendar SEQUENCE is a nonnegative signed 32-bit integer.
pub fn is_calendar_sequence(value: &Value) -> bool {
    whole_number(Some(value)).is_some_and(|n| (0.0..=2_147_483_647.0).contains(&n))
}

/// The calendar day of a `YYYY-MM-DD` string.
pub(crate) fn parse_day(value: &str) -> Option<NaiveDate> {
    let bytes = value.as_bytes();
    let shaped = bytes.len() == 10
        && bytes.iter().enumerate().all(|(i, b)| match i {
            4 | 7 => *b == b'-',
            _ => b.is_ascii_digit(),
        });
    if !shaped {
        return None;
    }
    NaiveDate::from_ymd_opt(
        value[..4].parse().ok()?,
        value[5..7].parse().ok()?,
        value[8..].parse().ok()?,
    )
}

/// True for a real calendar date written as YYYY-MM-DD.
pub fn is_iso_date(value: &Value) -> bool {
    value.as_str().is_some_and(|day| parse_day(day).is_some())
}

fn is_day(value: Option<&Value>) -> bool {
    value.is_some_and(is_iso_date)
}

/// Days since 1970-01-01.
pub(crate) fn day_number(date: &str) -> Option<i64> {
    let epoch = NaiveDate::from_ymd_opt(1970, 1, 1)?;
    Some(parse_day(date)?.signed_duration_since(epoch).num_days())
}

/// True when a rule applies only to evidence of the represented use.
pub fn is_source_usage_rule(rule: &RegistryRule) -> bool {
    source_scoped(rule.usage_scope.as_deref(), rule.extensions.get("x-usage"))
}

fn source_scoped(usage_scope: Option<&str>, x_usage: Option<&Value>) -> bool {
    let scope = usage_scope.or_else(|| x_usage?.get("scope")?.as_str());
    scope == Some("source")
}

/// Whether this rule can contribute to a component's own lifecycle verdict.
pub fn is_component_rule(rule: &RegistryRule) -> bool {
    component_scoped(
        &rule.purl,
        rule.usage_scope.as_deref(),
        rule.extensions.get("x-usage"),
        rule.usage.as_deref(),
    )
}

/// [`is_component_rule`] on the fields it reads.
pub(crate) fn component_scoped(
    purl: &str,
    usage_scope: Option<&str>,
    x_usage: Option<&Value>,
    usage: Option<&[crate::types::domain::UsageMatcher]>,
) -> bool {
    use crate::types::domain::UsageMatcher::Symbol;
    !source_scoped(usage_scope, x_usage)
        && usage.is_none_or(|usage| {
            usage
                .iter()
                .any(|matcher| !matches!(matcher, Symbol { .. }))
                || browser_symbol(purl, usage)
        })
}

/// A browser symbol PURL identifies an API usage directly.
pub fn is_browser_symbol_rule(rule: &RegistryRule) -> bool {
    rule.usage
        .as_deref()
        .is_some_and(|usage| browser_symbol(&rule.purl, usage))
}

fn browser_symbol(purl: &str, usage: &[crate::types::domain::UsageMatcher]) -> bool {
    static SYMBOL_PURL: LazyLock<Regex> = LazyLock::new(|| {
        pattern("^pkg:generic/browser-extension/(?:chrome|edge|firefox)/symbol/([^/]+)$")
    });
    let Some(symbol) = SYMBOL_PURL.captures(purl).map(|c| c[1].to_owned()) else {
        return false;
    };
    !usage.is_empty() && usage.iter().all(|matcher| {
        matches!(matcher, crate::types::domain::UsageMatcher::Symbol { module, symbol: name, .. }
                if module.as_ref().is_none_or(String::is_empty) && *name == symbol)
    })
}

/// Deadline for a version already matched by this rule. Grouped rules leave unverified lines undated.
pub fn deadline_for_version(rule: &RegistryRule, version: &str) -> Option<String> {
    let hinted = match rule.extensions.get("x-release-line-deadlines") {
        Some(Value::Object(lines)) if rule.release_line_deadlines.is_none() => Some(lines),
        _ => None,
    };
    if rule.release_line_deadlines.is_none() && hinted.is_none() {
        return rule.deadline.clone();
    }
    let deadlines = |line: &str| match hinted {
        Some(lines) => lines.get(line).map(|date| js_string(Some(date))),
        None => rule.release_line_deadlines.as_ref()?.get(line).cloned(),
    };
    let line = VERSION_LINE.captures(js_trim(version))?;
    let number = |text: &str| js_number(text.parse().unwrap_or(f64::INFINITY));
    let major = number(&line[1]);
    let minor = line
        .get(2)
        .and_then(|minor| deadlines(&format!("{major}.{}", number(minor.as_str()))));
    minor
        .or_else(|| deadlines(&major))
        .filter(|date| parse_day(date).is_some())
}

/// The rule's id, and its ecosystem when it must match the registry's.
fn identity_issues(rule: &Map<String, Value>, problem: &mut Problem, ecosystem: Option<&str>) {
    match non_empty(rule.get("id")) {
        None => problem.add("id is required"),
        Some(id) if !RULE_ID.is_match(id) => {
            problem.add("id must use lowercase letters, numbers, dots, and hyphens");
        }
        Some(_) => {}
    }
    match non_empty(rule.get("ecosystem")) {
        Some(found) if SLUG.is_match(found) => {
            if let Some(expected) = ecosystem.filter(|expected| *expected != found) {
                problem.add(format!(
                    "ecosystem \"{found}\" does not match the registry ecosystem \"{expected}\""
                ));
            }
        }
        _ => problem.add("ecosystem is required and must be a lowercase slug"),
    }
}

/// Where the problems of one record go.
struct Problem<'a> {
    name: String,
    issues: &'a mut Vec<String>,
}

impl Problem<'_> {
    fn add(&mut self, message: impl std::fmt::Display) {
        self.issues.push(format!("{}{message}", self.name));
    }
}

/// Unknown fields, and extension keys whose value is not an object.
fn field_key_issues(rule: &Map<String, Value>, problem: &mut Problem) {
    for (key, value) in js_entries(rule) {
        let extension = EXTENSION.is_match(key);
        if !RULE_FIELDS.contains(&key.as_str()) && !extension {
            problem.add(format!("unknown field \"{key}\""));
        }
        if extension && !value.is_object() {
            problem.add(format!("{key} must be an object"));
        }
        if key == "x-ical"
            && let Some(metadata) = value.as_object()
            && !metadata.get("sequence").is_some_and(is_calendar_sequence)
        {
            problem.add("x-ical.sequence must be a nonnegative signed 32-bit integer");
        }
    }
}

fn requires_issues(requires: &Value, problem: &mut Problem) {
    let Some(requires) = requires.as_object().filter(|object| !object.is_empty()) else {
        problem.add("requires must be an object with at least one runtime");
        return;
    };
    for (runtime, minimum) in js_entries(requires) {
        if runtime != "node" && runtime != "python" {
            problem.add(format!("requires has unknown runtime \"{runtime}\""));
        } else if !minimum.as_str().is_some_and(|v| REQUIREMENT.is_match(v)) {
            problem.add(format!(
                "requires.{runtime} must be a version such as \"18.0.0\""
            ));
        }
    }
}

fn joined<T: std::fmt::Display>(values: &[T]) -> String {
    values
        .iter()
        .map(ToString::to_string)
        .collect::<Vec<_>>()
        .join(", ")
}

/// Title, summary, severity, event, replacement, and requires.
fn description_issues(rule: &Map<String, Value>, problem: &mut Problem) {
    for field in ["title", "summary"] {
        if !is_non_empty(rule.get(field)) {
            problem.add(format!("{field} is required"));
        }
    }
    if !text(rule.get("severity"))
        .is_some_and(|found| Severity::ALL.iter().any(|s| s.as_str() == found))
    {
        problem.add(format!("severity must be one of {}", joined(Severity::ALL)));
    }
    if !text(rule.get("event"))
        .is_some_and(|found| LifecycleEvent::ALL.iter().any(|e| e.as_str() == found))
    {
        problem.add(format!(
            "event must be one of {}",
            joined(LifecycleEvent::ALL)
        ));
    }
    if rule.contains_key("replacement") && !is_non_empty(rule.get("replacement")) {
        problem.add("replacement must be a non-empty string");
    }
    if let Some(requires) = rule.get("requires") {
        requires_issues(requires, problem);
    }
}

/// The deadline, and the announced date a scheduled end of life needs (decision 0010).
fn deadline_issues(rule: &Map<String, Value>, problem: &mut Problem) {
    if rule.contains_key("deadline") && !is_day(rule.get("deadline")) {
        problem.add("deadline must be a valid date (YYYY-MM-DD)");
    }
    if let Some(release) = rule.get("releaseDate") {
        if !is_iso_date(release) {
            problem.add("releaseDate must be a valid date (YYYY-MM-DD)");
        } else if is_day(rule.get("deadline")) && release.as_str() > text(rule.get("deadline")) {
            problem.add("releaseDate must not be later than the announced end");
        }
    }
    if rule.get("lts").is_some_and(|lts| *lts != Value::Bool(true)) {
        problem.add(
            "lts must be true when present; omit it for lines without a vendor LTS designation",
        );
    }
    if rule
        .get("calendarSequence")
        .is_some_and(|value| !is_calendar_sequence(value))
    {
        problem.add("invalid calendarSequence");
    }
    if rule.contains_key("usageScope") && text(rule.get("usageScope")) != Some("source") {
        problem.add("invalid usageScope");
    }
    if rule
        .get("estimated")
        .is_some_and(|value| !value.is_boolean())
    {
        problem.add("estimated must be boolean");
    }
    if rule.contains_key("endOfLifeMonth")
        && !text(rule.get("endOfLifeMonth")).is_some_and(|month| MONTH.is_match(month))
    {
        problem.add("invalid endOfLifeMonth");
    }
    for key in ["releaseLineDeadlines", "x-release-line-deadlines"] {
        match rule.get(key) {
            None => {}
            Some(Value::Object(lines)) => {
                if lines.is_empty()
                    || lines
                        .iter()
                        .any(|(line, date)| !LINE.is_match(line) || !is_iso_date(date))
                {
                    problem.add(format!(
                        "{key} must map major or major.minor release lines to calendar dates"
                    ));
                }
            }
            Some(_) => problem.add(format!("{key} must be an object")),
        }
    }
    let event = text(rule.get("event"));
    if event == Some("end-of-active-support") && !rule.contains_key("deadline") {
        problem.add("an end-of-active-support rule needs the announced date as its deadline");
    }
    // An announced end of life that has not happened yet (decision 0010).
    if event != Some("scheduled-end-of-life") {
        return;
    }
    if !rule.contains_key("deadline") {
        problem.add("a scheduled-end-of-life rule needs the announced date as its deadline");
    }
    if text(rule.get("severity")) != Some("low") {
        problem.add("a scheduled-end-of-life rule must have severity low");
    }
}

/// Checks the purl and returns its type when it parses, so the version scheme can be matched to it.
fn purl_issues(rule: &Map<String, Value>, problem: &mut Problem) -> Option<String> {
    let Some(purl) = non_empty(rule.get("purl")) else {
        problem.add("purl is required");
        return None;
    };
    match parse_purl(purl).and_then(|parsed| Ok((identity_of(&parsed)?, parsed.kind))) {
        Ok((identity, kind)) => {
            if identity != purl {
                problem.add(format!(
                    "purl must be canonical and version-less (expected \"{identity}\")"
                ));
            }
            Some(kind)
        }
        Err(error) => {
            problem.add(format!("purl is invalid: {}", error.message));
            None
        }
    }
}

fn vers_issues(rule: &Map<String, Value>, problem: &mut Problem, purl_type: Option<&str>) {
    let Some(vers) = non_empty(rule.get("vers")) else {
        problem.add("vers is required");
        return;
    };
    let checked = parse_vers(vers).and_then(|range| {
        version_scheme(&range.scheme)?;
        validate_vers_versions(&range)?;
        Ok(range.scheme)
    });
    match checked {
        Ok(scheme) => {
            let kind = purl_type.unwrap_or_default();
            if let Some(allowed) = schemes_for_purl_type(kind)
                && !allowed.contains(&scheme.as_str())
            {
                problem.add(format!(
                    "vers scheme \"{scheme}\" does not fit purl type \"{kind}\" (use {})",
                    allowed.join(" or ")
                ));
            }
        }
        Err(error) => problem.add(format!("vers is invalid: {}", error.message)),
    }
}

fn source_issues(source: &Value, index: usize, problem: &mut Problem, prefix: &str) {
    let source = source.as_object();
    let get = |key: &str| source.and_then(|source| source.get(key));
    if !is_non_empty(get("title")) {
        problem.add(format!("{prefix}sources[{index}].title is required"));
    }
    if !non_empty(get("url")).is_some_and(is_https) {
        problem.add(format!("{prefix}sources[{index}].url must be an https URL"));
    }
    if get("accessedAt").is_none() {
        problem.add(format!(
            "{prefix}sources[{index}].accessedAt is required (YYYY-MM-DD)"
        ));
    } else if !is_day(get("accessedAt")) {
        problem.add(format!(
            "{prefix}sources[{index}].accessedAt must be a valid date (YYYY-MM-DD)"
        ));
    }
    if get("archiveUrl").is_some() && !non_empty(get("archiveUrl")).is_some_and(is_https) {
        problem.add(format!(
            "{prefix}sources[{index}].archiveUrl must be an https URL"
        ));
    }
    if get("archivedAt").is_some() && !is_day(get("archivedAt")) {
        problem.add(format!(
            "{prefix}sources[{index}].archivedAt must be a valid date (YYYY-MM-DD)"
        ));
    }
    if get("pointer").is_some()
        && !non_empty(get("pointer")).is_some_and(|pointer| pointer.starts_with('/'))
    {
        problem.add(format!(
            "{prefix}sources[{index}].pointer must be a JSON pointer starting with \"/\""
        ));
    }
}

fn only_keys(object: &Map<String, Value>, allowed: &[&str]) -> bool {
    object.keys().all(|key| allowed.contains(&key.as_str()))
}

fn runtime_issues(row: &Value, purl: Option<&Value>, problem: &mut Problem) {
    let row = row.as_object().filter(|row| {
        row.get("purl") == purl
            && is_non_empty(row.get("latest"))
            && is_non_empty(row.get("runtime"))
            && only_keys(
                row,
                &[
                    "purl",
                    "runtime",
                    "latest",
                    "constraint",
                    "history",
                    "source",
                    "lines",
                ],
            )
    });
    let Some(row) = row else {
        return problem.add("invalid runtime observation");
    };
    let source = |value: Option<&Value>| {
        value.and_then(Value::as_object).is_some_and(|s| {
            only_keys(s, &["url", "accessedAt"])
                && is_day(s.get("accessedAt"))
                && text(s.get("url")).is_some_and(is_https)
        })
    };
    if !source(row.get("source")) {
        problem.add("invalid registry source");
    }
    if row.contains_key("constraint") && !is_non_empty(row.get("constraint")) {
        problem.add("invalid constraint");
    }
    if !row.contains_key("lines") && !row.contains_key("history") {
        return;
    }
    let lines = row
        .get("lines")
        .and_then(Value::as_array)
        .filter(|lines| !lines.is_empty());
    // TypeScript tests the constraint only for truthiness here, so `1` or `{}` passes.
    let constrained = row.get("constraint").is_some_and(|c| {
        !(c.is_null() || *c == Value::Bool(false) || c.as_f64() == Some(0.0) || c == "")
    });
    let (Some(lines), true, true) = (lines, constrained, source(row.get("history"))) else {
        return problem.add("runtime evidence needs constraint, history and lines");
    };
    for line in lines {
        let line = line.as_object().filter(|line| {
            is_non_empty(line.get("version"))
                && is_non_empty(line.get("ruleId"))
                && is_day(line.get("deadline"))
                && source(line.get("source"))
                && is_non_empty(line.get("vers"))
                && only_keys(line, &["version", "ruleId", "deadline", "source", "vers"])
        });
        let Some(line) = line else {
            problem.add("invalid runtime line");
            continue;
        };
        let vers = text(line.get("vers")).unwrap_or_default();
        let version = text(line.get("version")).unwrap_or_default();
        match parse_vers(vers).and_then(|range| vers_contains(&range, version)) {
            Ok(true) => {}
            Ok(false) => problem.add("runtime version outside line"),
            Err(_) => problem.add("invalid runtime range"),
        }
    }
}

fn unmaintained_issues(value: Option<&Value>, problem: &mut Problem) {
    let Some(items) = value.and_then(Value::as_array).filter(|a| !a.is_empty()) else {
        problem.add("unmaintained evidence must be a nonempty array");
        return;
    };
    for item in items {
        let Some(item) = item.as_object() else {
            problem.add("unmaintained evidence must be an object");
            continue;
        };
        let kind = text(item.get("kind"));
        let inactivity = kind == Some("publication-inactive");
        let mut keys = vec!["kind", "confidence", "source", "observedAt"];
        if inactivity {
            keys.extend(["lastPublishedAt", "thresholdDays"]);
        }
        if !only_keys(item, &keys) {
            problem.add("unknown unmaintained evidence field");
        }
        if !inactivity && kind != Some("repository-archived") && kind != Some("registry-abandoned")
        {
            problem.add("unknown unmaintained evidence kind");
        }
        if text(item.get("confidence")) != Some(if inactivity { "low" } else { "confirmed" }) {
            problem.add("invalid unmaintained evidence confidence");
        }
        let null = Value::Null;
        let source = item.get("source");
        source_issues(
            source.unwrap_or(&null),
            0,
            problem,
            "unmaintained evidence: ",
        );
        let observed = item.get("observedAt").filter(|day| is_iso_date(day));
        let accessed = source
            .and_then(|source| source.get("accessedAt"))
            .filter(|day| is_iso_date(day));
        if observed.is_none() || accessed.is_none() || text(observed) > text(accessed) {
            problem
                .add("unmaintained evidence needs an observation day no later than source access");
        }
        if inactivity {
            let published = item.get("lastPublishedAt").filter(|day| is_iso_date(day));
            let threshold = whole_number(item.get("thresholdDays"))
                .filter(|days| (1.0..=9_007_199_254_740_991.0).contains(days));
            let reached = match (text(observed), text(published), threshold) {
                (Some(observed), Some(published), Some(threshold)) => {
                    publication_age(published, observed) >= threshold
                }
                _ => false,
            };
            if !reached {
                problem
                    .add("inactivity must reach its publication threshold on the observation day");
            }
        }
    }
}

fn sources_issues(rule: &Map<String, Value>, problem: &mut Problem) {
    let Some(sources) = rule
        .get("sources")
        .and_then(Value::as_array)
        .filter(|a| !a.is_empty())
    else {
        problem.add("sources must list at least one authoritative source");
        return;
    };
    for (index, source) in sources.iter().enumerate() {
        source_issues(source, index, problem, "");
    }
}

fn valid_check(value: &Value) -> bool {
    value.as_object().is_some_and(|check| {
        text(check.get("check")).is_some_and(|v| PROVENANCE_CHECK_NAMES.contains(&v))
            && text(check.get("result")).is_some_and(|v| ["pass", "fail", "skipped"].contains(&v))
            && is_day(check.get("at"))
            && text(check.get("tool")).is_some_and(|tool| {
                tool.split_once('@').is_some_and(|(name, version)| {
                    !name.is_empty()
                        && !name.chars().any(js_space)
                        && CHECK_TOOL_VERSION.is_match(version)
                })
            })
            && check.len() == 4
    })
}

fn provenance_issues(rule: &Map<String, Value>, problem: &mut Problem) {
    let Some(provenance) = rule.get("provenance").and_then(Value::as_object) else {
        problem.add("provenance is required");
        return;
    };
    let get = |key: &str| provenance.get(key);
    for field in ["observedAt", "reviewedAt"] {
        if get(field).is_none() {
            problem.add(format!("provenance.{field} is required"));
        } else if !is_day(get(field)) {
            problem.add(format!(
                "provenance.{field} must be a valid date (YYYY-MM-DD)"
            ));
        }
    }
    if is_day(get("observedAt"))
        && is_day(get("reviewedAt"))
        && text(get("reviewedAt")) < text(get("observedAt"))
    {
        problem.add("provenance.reviewedAt must not be earlier than provenance.observedAt");
    }
    if !is_non_empty(get("reviewer")) {
        problem.add("provenance.reviewer is required");
    }
    if get("method").is_none() {
        problem.add("provenance.method is required");
    } else if !text(get("method"))
        .is_some_and(|m| ProvenanceMethod::ALL.iter().any(|p| p.as_str() == m))
    {
        problem.add("provenance.method must be one of manual, imported, or upstream");
    }
    if let Some(reviewers) = get("reviewers")
        && !reviewers
            .as_array()
            .is_some_and(|a| !a.is_empty() && a.iter().all(|r| is_non_empty(Some(r))))
    {
        problem.add("provenance.reviewers must be a non-empty list of non-empty strings");
    }
    for field in ["importer", "importerVersion"] {
        if get(field).is_some() && !is_non_empty(get(field)) {
            problem.add(format!("provenance.{field} must be a non-empty string"));
        }
    }
    if let Some(checks) = get("checks")
        && !checks.as_array().is_some_and(|a| a.iter().all(valid_check))
    {
        problem.add("provenance.checks must be a list of supported checks with a valid result, day and versioned tool");
    }
}

fn cites_source(rule: &Map<String, Value>, url: Option<&Value>) -> bool {
    url.and_then(Value::as_str).is_some_and(|url| {
        rule.get("sources")
            .and_then(Value::as_array)
            .is_some_and(|sources| sources.iter().any(|s| text(s.get("url")) == Some(url)))
    })
}

fn evidence_absence_issues(rule: &Map<String, Value>, problem: &mut Problem) {
    let reason_is = |object: &Map<String, Value>, reasons: [&str; 2]| {
        text(object.get("reason")).is_some_and(|reason| reasons.contains(&reason))
    };
    if let Some(single) = rule.get("singleSource")
        && !single.as_object().is_some_and(|s| {
            reason_is(s, ["sole-publisher", "second-source-unavailable"])
                && is_non_empty(s.get("note"))
                && s.len() == 2
        })
    {
        problem.add("singleSource must contain a supported reason and a non-empty note");
    }
    if let Some(absent) = rule.get("noDeadline") {
        if !absent.as_object().is_some_and(|a| {
            reason_is(a, ["vendor-states-no-date", "vendor-gives-no-date"])
                && is_day(a.get("checkedAt"))
                && a.len() == 3
                && cites_source(rule, a.get("source"))
        }) {
            problem.add("noDeadline must contain a supported reason, a cited source URL and a valid checkedAt day");
        }
        if rule.contains_key("deadline") {
            problem.add("noDeadline cannot appear with deadline");
        }
    }
    if let Some(absent) = rule.get("noSuccessor") {
        if !absent.as_object().is_some_and(|a| {
            reason_is(a, ["vendor-names-none", "removed-without-replacement"])
                && a.len() == 2
                && cites_source(rule, a.get("source"))
        }) {
            problem.add("noSuccessor must contain a supported reason and a cited source URL");
        }
        if rule.contains_key("replacements") {
            problem.add("noSuccessor cannot appear with replacements");
        }
    }
}

fn confidence_issues(rule: &Map<String, Value>, problem: &mut Problem) {
    let confidence = text(rule.get("confidence"));
    if rule.contains_key("confidence")
        && !matches!(confidence, Some("confirmed" | "likely" | "tentative"))
    {
        problem.add("confidence must be one of \"confirmed\", \"likely\", \"tentative\"");
    }
    if rule.contains_key("confidenceNote") && !is_non_empty(rule.get("confidenceNote")) {
        problem.add("confidenceNote must be a non-empty string");
    }
    if confidence == Some("tentative") && !is_non_empty(rule.get("confidenceNote")) {
        problem.add("confidenceNote is required when confidence is tentative");
    }
    if confidence == Some("confirmed")
        && !is_day(rule.get("provenance").and_then(|p| p.get("reviewedAt")))
    {
        problem.add("confirmed confidence requires a valid reviewedAt date in provenance");
    }
}

fn replacements_issues(rule: &Map<String, Value>, problem: &mut Problem) {
    let Some(replacements) = rule.get("replacements") else {
        return;
    };
    let Some(replacements) = replacements.as_array() else {
        problem.add("replacements must be an array");
        return;
    };
    for (i, item) in replacements.iter().enumerate() {
        let Some(item) = item.as_object() else {
            problem.add(format!("replacements[{i}] must be an object"));
            continue;
        };
        match non_empty(item.get("purl")) {
            None => problem.add(format!("replacements[{i}].purl is required")),
            Some(purl) => {
                if let Err(error) = parse_purl(purl) {
                    problem.add(format!(
                        "replacements[{i}].purl is invalid: {}",
                        error.message
                    ));
                }
            }
        }
        if !is_non_empty(item.get("name")) {
            problem.add(format!("replacements[{i}].name is required"));
        }
        if !matches!(
            text(item.get("kind")),
            Some("successor" | "alternative" | "upgrade")
        ) {
            problem.add(format!(
                "replacements[{i}].kind must be one of \"successor\", \"alternative\", \"upgrade\""
            ));
        }
        if item.contains_key("vers") {
            match non_empty(item.get("vers")) {
                None => problem.add(format!("replacements[{i}].vers must be a non-empty string")),
                Some(vers) => {
                    if let Err(error) = parse_vers(vers) {
                        problem.add(format!(
                            "replacements[{i}].vers is invalid: {}",
                            error.message
                        ));
                    }
                }
            }
        }
        if item.contains_key("note") && !is_non_empty(item.get("note")) {
            problem.add(format!("replacements[{i}].note must be a non-empty string"));
        }
        for (key, _) in js_entries(item) {
            if !["purl", "vers", "name", "kind", "note"].contains(&key.as_str()) {
                problem.add(format!("replacements[{i}] has unknown field \"{key}\""));
            }
        }
    }
}

fn rule_issues(rule: &Value, index: usize, ecosystem: Option<&str>, issues: &mut Vec<String>) {
    let Some(rule) = rule.as_object() else {
        issues.push(format!("rules[{index}]: must be an object"));
        return;
    };
    let name = match non_empty(rule.get("id")) {
        Some(id) => format!("rule \"{id}\": "),
        None => format!("rules[{index}]: "),
    };
    let problem = &mut Problem { name, issues };

    identity_issues(rule, problem, ecosystem);
    field_key_issues(rule, problem);
    description_issues(rule, problem);
    deadline_issues(rule, problem);
    let purl_type = purl_issues(rule, problem);
    vers_issues(rule, problem, purl_type.as_deref());
    sources_issues(rule, problem);
    if rule.contains_key("unmaintainedEvidence") {
        unmaintained_issues(rule.get("unmaintainedEvidence"), problem);
    }
    if let Some(runtime) = rule.get("runtimeSupport") {
        runtime_issues(runtime, rule.get("purl"), problem);
    }
    provenance_issues(rule, problem);
    evidence_absence_issues(rule, problem);
    confidence_issues(rule, problem);
    replacements_issues(rule, problem);

    if rule
        .get("migration")
        .is_some_and(|m| !is_migration_guidance(m))
    {
        problem.add("migration is not valid migration guidance");
    }
    if rule.get("usage").is_some_and(|usage| {
        !usage
            .as_array()
            .is_some_and(|a| a.iter().all(is_usage_matcher))
    }) {
        problem.add("usage must be a list of valid usage matchers");
    }
    let source_scoped = text(rule.get("usageScope")) == Some("source")
        || text(rule.get("x-usage").and_then(|hints| hints.get("scope"))) == Some("source");
    if source_scoped
        && !rule
            .get("usage")
            .and_then(Value::as_array)
            .is_some_and(|a| !a.is_empty())
    {
        problem.add("x-usage.scope \"source\" requires a usage matcher");
    }
}

fn support_context_issues(value: &Value, issues: &mut Vec<String>) {
    let top = &mut Problem {
        name: "supportContext: ".to_owned(),
        issues,
    };
    let Some(value) = value
        .as_object()
        .filter(|v| only_keys(v, &["claims", "fixes"]))
    else {
        top.add("must contain claims and optional fixes");
        return;
    };
    let check_scope = |scope: Option<&Value>, problem: &mut Problem| {
        let Some(scope) = scope else { return };
        let Some(scope) = scope.as_object().filter(|s| {
            only_keys(
                s,
                &[
                    "distribution",
                    "release",
                    "stream",
                    "provider",
                    "plan",
                    "build",
                    "repository",
                    "architecture",
                ],
            )
        }) else {
            problem.add("scope has unknown fields");
            return;
        };
        for (key, item) in js_entries(scope) {
            if !is_non_empty(Some(item)) {
                problem.add(format!("scope.{key} must be a non-empty string"));
            }
        }
    };
    let check_sources = |sources: Option<&Value>, problem: &mut Problem| {
        let Some(sources) = sources.and_then(Value::as_array).filter(|a| !a.is_empty()) else {
            problem.add("sources must list at least one authoritative source");
            return;
        };
        for (index, source) in sources.iter().enumerate() {
            source_issues(source, index, problem, "");
        }
    };
    let check_conditions = |conditions: Option<&Value>, problem: &mut Problem, label: &str| {
        if conditions.is_some_and(|c| {
            !c.as_array()
                .is_some_and(|a| a.iter().all(|item| is_non_empty(Some(item))))
        }) {
            problem.add(format!("{label}conditions must be a non-empty string list"));
        }
    };
    let Some(claims) = value
        .get("claims")
        .and_then(Value::as_array)
        .filter(|a| !a.is_empty())
    else {
        top.add("claims must be a non-empty array");
        return;
    };
    // TypeScript reports scope, source and condition problems without the claim's label.
    let canonical = |purl: &str, label: &str, problem: &mut Problem| match parse_purl(purl)
        .and_then(|parsed| identity_of(&parsed))
    {
        Ok(identity) => {
            if identity != purl {
                problem.add(format!(
                    "{label}: purl must be canonical and version-less (expected \"{identity}\")"
                ));
            }
            Some(identity)
        }
        Err(error) => {
            problem.add(format!("{label}: purl is invalid: {}", error.message));
            None
        }
    };
    let mut ids = HashSet::new();
    for (index, claim) in claims.iter().enumerate() {
        let label = match non_empty(claim.get("id")) {
            Some(id) => format!("claim \"{id}\""),
            None => format!("claims[{index}]"),
        };
        let Some(claim) = claim.as_object() else {
            top.add(format!("{label}: must be an object"));
            continue;
        };
        macro_rules! fail {
            ($($message:tt)*) => {
                top.add(format!("{label}: {}", format!($($message)*)))
            };
        }
        match non_empty(claim.get("id")) {
            None => fail!("id is required"),
            Some(id) => {
                if !ids.insert(id.to_owned()) {
                    fail!("id is duplicated");
                }
            }
        }
        if !matches!(
            text(claim.get("layer")),
            Some("upstream" | "distribution" | "managed-service" | "commercial")
        ) {
            fail!("invalid layer");
        }
        if !matches!(
            text(claim.get("status")),
            Some("supported" | "unsupported" | "end-of-life")
        ) {
            fail!("invalid status");
        }
        let identity = match non_empty(claim.get("purl")) {
            Some(purl) => canonical(purl, &label, top),
            None => {
                fail!("purl is required");
                None
            }
        };
        match non_empty(claim.get("vers")) {
            None => fail!("vers is required"),
            Some(vers) => {
                if let Err(error) = parse_vers(vers) {
                    fail!("vers is invalid: {}", error.message);
                }
            }
        }
        if identity.is_some_and(|identity| !identity.is_empty()) {
            check_scope(claim.get("scope"), top);
        }
        if claim
            .get("requiresEntitlement")
            .is_some_and(|v| !v.is_boolean())
        {
            fail!("requiresEntitlement must be boolean");
        }
        for key in ["effectiveFrom", "effectiveTo", "withdrawnOn"] {
            if claim.contains_key(key) && !is_day(claim.get(key)) {
                fail!("{key} must be a valid date");
            }
        }
        let (from, to) = (claim.get("effectiveFrom"), claim.get("effectiveTo"));
        if is_day(from) && is_day(to) && text(from) > text(to) {
            fail!("effectiveFrom must not be after effectiveTo");
        }
        check_conditions(claim.get("conditions"), top, "");
        check_sources(claim.get("sources"), top);
        for (key, _) in js_entries(claim) {
            if ![
                "id",
                "layer",
                "purl",
                "vers",
                "status",
                "scope",
                "requiresEntitlement",
                "effectiveFrom",
                "effectiveTo",
                "withdrawnOn",
                "conditions",
                "sources",
            ]
            .contains(&key.as_str())
            {
                fail!("unknown field \"{key}\"");
            }
        }
    }
    let Some(fixes) = value.get("fixes") else {
        return;
    };
    let Some(fixes) = fixes.as_array().filter(|a| !a.is_empty()) else {
        top.add("fixes must be a non-empty array when present");
        return;
    };
    for (index, fix) in fixes.iter().enumerate() {
        let label = match non_empty(fix.get("id")) {
            Some(id) => format!("fix \"{id}\""),
            None => format!("fixes[{index}]"),
        };
        let Some(fix) = fix.as_object() else {
            top.add(format!("{label}: must be an object"));
            continue;
        };
        macro_rules! fail {
            ($($message:tt)*) => {
                top.add(format!("{label}: {}", format!($($message)*)))
            };
        }
        match non_empty(fix.get("id")) {
            None => fail!("id is required"),
            Some(id) => {
                if !ids.insert(id.to_owned()) {
                    fail!("id is duplicated");
                }
            }
        }
        if !matches!(
            text(fix.get("layer")),
            Some("distribution" | "managed-service" | "commercial")
        ) {
            fail!("invalid fix layer");
        }
        match non_empty(fix.get("purl")) {
            None => fail!("purl is required"),
            Some(purl) => {
                canonical(purl, &label, top);
            }
        }
        match non_empty(fix.get("vers")) {
            None => fail!("vers is required"),
            Some(vers) => {
                if let Err(error) = parse_vers(vers) {
                    fail!("vers is invalid: {}", error.message);
                }
            }
        }
        if !is_non_empty(fix.get("build")) {
            fail!("build is required");
        }
        let advisory = fix
            .get("advisory")
            .and_then(Value::as_object)
            .filter(|a| is_non_empty(a.get("id")) && is_non_empty(a.get("url")));
        match advisory {
            None => fail!("advisory with id and url is required"),
            Some(advisory) => {
                if !text(advisory.get("url")).is_some_and(is_https) {
                    fail!("advisory.url must be an https URL");
                }
            }
        }
        check_scope(fix.get("scope"), top);
        check_conditions(fix.get("conditions"), top, "");
        check_sources(fix.get("sources"), top);
        for (key, _) in js_entries(fix) {
            if ![
                "id",
                "layer",
                "purl",
                "vers",
                "build",
                "advisory",
                "scope",
                "conditions",
                "sources",
            ]
            .contains(&key.as_str())
            {
                fail!("unknown field \"{key}\"");
            }
        }
    }
}

/// `new Set().has` over JSON values: objects and arrays are equal only to themselves.
fn first_of(seen: &mut HashSet<Option<String>>, value: Option<&Value>) -> bool {
    match value {
        Some(Value::Array(_) | Value::Object(_)) => true,
        value => seen.insert(value.map(Value::to_string)),
    }
}

/// Lists every problem in a v2 registry, or an empty list when it is valid. Never fails.
pub fn registry_v2_issues(value: &Value) -> Vec<String> {
    let Some(registry) = value.as_object() else {
        return vec!["registry must be a JSON object".to_owned()];
    };
    let mut issues = Vec::new();
    let version = registry.get("schemaVersion");
    if text(version) != Some(REGISTRY_V2_SCHEMA_VERSION) {
        let found = match version {
            None | Some(Value::Null) => "missing".to_owned(),
            version => js_string(version),
        };
        issues.push(format!(
            "schemaVersion must be \"{REGISTRY_V2_SCHEMA_VERSION}\", found \"{found}\""
        ));
    }
    let ecosystem = non_empty(registry.get("ecosystem")).filter(|e| SLUG.is_match(e));
    if ecosystem.is_none() {
        issues.push("ecosystem is required and must be a lowercase slug".to_owned());
    }
    if let Some(freshness) = registry.get("freshness")
        && !whole_number(freshness.get("maxReviewAgeDays")).is_some_and(|days| days >= 1.0)
    {
        issues.push("freshness.maxReviewAgeDays must be a positive integer".to_owned());
    }
    for (key, _) in js_entries(registry) {
        if ![
            "schemaVersion",
            "ecosystem",
            "freshness",
            "rules",
            "unmaintained",
            "runtimeSupport",
            "supportContext",
        ]
        .contains(&key.as_str())
        {
            issues.push(format!("unknown field \"{key}\""));
        }
    }

    if let Some(support) = registry.get("runtimeSupport") {
        match support.as_array().filter(|a| !a.is_empty()) {
            None => issues.push("runtimeSupport must be a nonempty array".to_owned()),
            Some(rows) => {
                let mut seen = HashSet::new();
                for row in rows {
                    let problem = &mut Problem {
                        name: "runtimeSupport: ".to_owned(),
                        issues: &mut issues,
                    };
                    let Some(record) = row.as_object() else {
                        problem.add("invalid record");
                        continue;
                    };
                    purl_issues(record, problem);
                    if !first_of(&mut seen, record.get("purl")) {
                        problem.add("duplicate package");
                    }
                    runtime_issues(row, record.get("purl"), problem);
                }
            }
        }
    }
    if let Some(unmaintained) = registry.get("unmaintained") {
        match unmaintained.as_array().filter(|a| !a.is_empty()) {
            None => issues.push("unmaintained must be a nonempty array".to_owned()),
            Some(rows) => {
                let mut identities = HashSet::new();
                for row in rows {
                    let Some(row) = row
                        .as_object()
                        .filter(|row| only_keys(row, &["purl", "evidence"]))
                    else {
                        issues
                            .push("unmaintained must contain purl and evidence records".to_owned());
                        continue;
                    };
                    let problem = &mut Problem {
                        name: format!("unmaintained \"{}\": ", js_string(row.get("purl"))),
                        issues: &mut issues,
                    };
                    purl_issues(row, problem);
                    if !first_of(&mut identities, row.get("purl")) {
                        problem.add("purl is duplicated");
                    }
                    unmaintained_issues(row.get("evidence"), problem);
                }
            }
        }
    }

    if let Some(context) = registry.get("supportContext") {
        support_context_issues(context, &mut issues);
    }
    let Some(rules) = registry.get("rules").and_then(Value::as_array) else {
        issues.push("rules must be an array".to_owned());
        return issues;
    };
    let mut seen = HashSet::new();
    for (index, rule) in rules.iter().enumerate() {
        rule_issues(rule, index, ecosystem, &mut issues);
        if let Some(id) = non_empty(rule.get("id"))
            && !seen.insert(id)
        {
            issues.push(format!("rule \"{id}\": id is duplicated"));
        }
    }
    issues
}

/// TypeScript caches validated documents by identity and text; nothing is cached here.
pub fn clear_registry_cache() {}

/// Validates a v2 registry and fails with one error that lists every problem found.
pub fn check_registry_v2(value: &Value) -> Result<(), EbbError> {
    let issues = registry_v2_issues(value);
    if issues.is_empty() {
        return Ok(());
    }
    let mut shown: Vec<String> = issues
        .iter()
        .take(20)
        .map(|issue| format!("- {issue}"))
        .collect();
    if issues.len() > 20 {
        shown.push(format!("- … and {} more", issues.len() - 20));
    }
    Err(registry_validation_error(format!(
        "Invalid registry ({} problem{}):\n{}",
        issues.len(),
        if issues.len() == 1 { "" } else { "s" },
        shown.join("\n")
    )))
}

/// [`check_registry_v2`], then the typed form. A string is parsed first.
///
/// shortcut: the typed form refuses `consequences` TypeScript does not check, and integers written as `1.0`.
pub fn validate_registry_v2(value: &Value) -> Result<Registry, EbbError> {
    if let Value::String(text) = value {
        let parsed: Value = serde_json::from_str(text)
            .map_err(|_| registry_validation_error("Invalid registry: not valid JSON"))?;
        return validate_registry_v2(&parsed);
    }
    check_registry_v2(value)?;
    serde_json::from_value(value.clone())
        .map_err(|error| registry_validation_error(format!("Invalid registry: {error}")))
}

#[derive(Clone, Debug, PartialEq, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct StaleRule {
    pub rule_id: String,
    pub reviewed_at: String,
    pub age_days: i64,
    pub max_review_age_days: i64,
}

/// Rules whose last review is older than the registry's review window.
pub fn stale_rules(registry: &Registry, now: SystemTime) -> Vec<StaleRule> {
    let max_review_age_days = registry
        .freshness
        .as_ref()
        .map_or(DEFAULT_MAX_REVIEW_AGE_DAYS, |f| f.max_review_age_days);
    let seconds = match now.duration_since(UNIX_EPOCH) {
        Ok(after) => after.as_secs_f64(),
        Err(before) => -before.duration().as_secs_f64(),
    };
    let today = (seconds / 86_400.0).floor() as i64;
    registry
        .rules
        .iter()
        .filter_map(|rule| {
            let age_days = today - day_number(&rule.provenance.reviewed_at)?;
            (age_days > max_review_age_days).then(|| StaleRule {
                rule_id: rule.id.clone(),
                reviewed_at: rule.provenance.reviewed_at.clone(),
                age_days,
                max_review_age_days,
            })
        })
        .collect()
}

const V2_ONLY_FIELDS: [&str; 12] = [
    "releaseLineDeadlines",
    "endOfLifeMonth",
    "estimated",
    "usageScope",
    "calendarSequence",
    "purl",
    "vers",
    "event",
    "provenance",
    "unmaintainedEvidence",
    "runtimeSupport",
    "consequences",
];

/// A v2 rule seen through the v1 shape detectors consume.
pub fn legacy_rule(rule: &Value) -> Result<Value, EbbError> {
    let mut view = Map::new();
    for (key, value) in rule.as_object().into_iter().flatten() {
        if !V2_ONLY_FIELDS.contains(&key.as_str()) && !EXTENSION.is_match(key) {
            view.insert(key.clone(), value.clone());
        }
    }
    let ecosystem = text(rule.get("ecosystem")).unwrap_or_default();
    let hint_key = format!("x-{ecosystem}");
    if EXTENSION.is_match(&hint_key)
        && let Some(hints) = rule.get(&hint_key).and_then(Value::as_object)
    {
        for (key, value) in hints {
            view.insert(key.clone(), value.clone());
        }
    }
    if ["npm", "dart", "github-actions"].contains(&ecosystem) {
        let purl = parse_purl(text(rule.get("purl")).unwrap_or_default())?;
        let identity = match &purl.namespace {
            Some(namespace) if !namespace.is_empty() => format!("{namespace}/{}", purl.name),
            _ => purl.name.clone(),
        };
        if (ecosystem == "npm" && purl.kind == "npm") || (ecosystem == "dart" && purl.kind == "pub")
        {
            view.insert("package".to_owned(), identity.clone().into());
        }
        if ecosystem == "github-actions" && purl.kind == "github" {
            view.insert("action".to_owned(), identity.into());
        }
    }
    Ok(Value::Object(view))
}

/// Loads a registry in the detector's own v1 format or the shared v2 format; returns the detector's rules.
pub fn load_registry_rules(
    value: &Value,
    schema_version: &str,
    is_rule: impl Fn(&Value) -> bool,
) -> Result<Vec<Value>, EbbError> {
    let found = value.get("schemaVersion");
    if value.is_object() && text(found) == Some(REGISTRY_V2_SCHEMA_VERSION) {
        check_registry_v2(value)?;
        let mut views = Vec::new();
        for rule in value["rules"].as_array().into_iter().flatten() {
            let view = legacy_rule(rule)?;
            if !is_rule(&view) {
                return Err(registry_validation_error(format!(
                    "Invalid registry rule \"{}\": it does not have the fields this detector reads. Check its \"x-{}\" hints.",
                    js_string(rule.get("id")),
                    js_string(rule.get("ecosystem")),
                )));
            }
            views.push(view);
        }
        return Ok(views);
    }
    if value.is_object() && found.is_some() && text(found) != Some(schema_version) {
        return Err(registry_validation_error(format!(
            "Unsupported registry schema: {}; expected {schema_version} or {REGISTRY_V2_SCHEMA_VERSION}.",
            js_string(found)
        )));
    }
    validate_registry(value, schema_version, is_rule)
}

/// Leaves out symbol-level rules, which detectors' rule readers would reject.
pub fn without_symbol_rules(data: &Value) -> Value {
    let Some(rules) = data.get("rules").and_then(Value::as_array) else {
        return data.clone();
    };
    let is_symbol_rule = |rule: &Value| {
        rule.get("usage")
            .and_then(Value::as_array)
            .is_some_and(|usage| usage.iter().any(|m| text(m.get("kind")) == Some("symbol")))
    };
    let kept: Vec<Value> = rules
        .iter()
        .filter(|rule| !is_symbol_rule(rule))
        .cloned()
        .collect();
    let mut result = data.clone();
    result["rules"] = kept.into();
    result
}

/// The code of the errors that are not `EbbError` in TypeScript.
pub(crate) const PLAIN: EbbErrorCode = EbbErrorCode::Internal;
