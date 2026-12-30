//! Ported from `src/pick-version.ts`: which release lines Ebb knows, and which one it would take.

use std::cmp::Ordering;
use std::sync::Arc;

use indexmap::IndexMap;
use serde_json::{Map, Value, json};

use crate::check_core::{check_error, put, resolve_candidate_rules};
use crate::errors::EbbError;
use crate::product_name::{products_from_rules, rank_products_for_name};
use crate::purl::{js_cmp, locale_compare, normalize_purl, purl_identity};
use crate::purl_alias::same_rule_identity;
use crate::registry::{
    LIFECYCLE_EVENT_PRECEDENCE, deadline_for_version, is_component_rule, js_entries, js_string,
    parse_day,
};
use crate::result::{days_left, invalid_date};
use crate::rule_match::Rule;
use crate::rule_versions::{release_line_from_vers, rule_covers_line_range};
use crate::types::registry::LifecycleEvent;
use crate::upcoming::today;
use crate::vers::{Comparator, parse_vers, vers_contains_str, version_scheme};

/// How far ahead an end date must sit before Ebb will recommend that line.
const RECOMMEND_AFTER_DAYS: i64 = 180;
const MAX_GAP_NOTES: usize = 20;

fn effective_event(rule: &Rule, deadline: Option<&str>, as_of: &str) -> LifecycleEvent {
    let reached = deadline.is_some_and(|day| !js_cmp(day, as_of).is_gt());
    if rule.event == LifecycleEvent::ScheduledEndOfLife && reached {
        LifecycleEvent::EndOfLife
    } else {
        rule.event
    }
}

fn seriousness(event: LifecycleEvent) -> usize {
    LIFECYCLE_EVENT_PRECEDENCE
        .iter()
        .position(|found| *found == event)
        .unwrap_or(LIFECYCLE_EVENT_PRECEDENCE.len())
}

/// `ended` is on or before the reference day, `ending` is later, `no-known-end` has no date.
fn line_status(event: LifecycleEvent, deadline: Option<&str>, as_of: &str) -> &'static str {
    match deadline {
        Some(day) if !js_cmp(day, as_of).is_gt() => "ended",
        Some(_) => "ending",
        None if matches!(
            event,
            LifecycleEvent::ScheduledEndOfLife | LifecycleEvent::EndOfActiveSupport
        ) =>
        {
            "no-known-end"
        }
        None => "ended",
    }
}

struct Selected {
    purl: Option<String>,
    rules: Vec<Arc<Rule>>,
}

fn select_custom(purl_or_name: &str, rules: &[Arc<Rule>]) -> Result<Selected, EbbError> {
    if purl_or_name.to_lowercase().starts_with("pkg:") {
        let identity = purl_identity(&normalize_purl(purl_or_name)?)?;
        let mut kept = Vec::new();
        for rule in rules {
            if same_rule_identity(&identity, &purl_identity(&rule.purl)?) {
                kept.push(rule.clone());
            }
        }
        return Ok(Selected {
            purl: Some(identity),
            rules: kept,
        });
    }
    let typed: Vec<_> = rules.iter().map(|rule| rule.typed.clone()).collect();
    let catalog = products_from_rules(&typed)?;
    let ranked = rank_products_for_name(purl_or_name, &catalog);
    let Some(widest) = ranked.first() else {
        return Ok(Selected {
            purl: None,
            rules: Vec::new(),
        });
    };
    if ranked
        .get(1)
        .is_some_and(|next| widest.rules.len() <= next.rules.len())
    {
        let matches: Vec<String> = ranked
            .iter()
            .map(|product| format!("\"{}\"", product.purl))
            .collect();
        return Err(check_error(format!(
            "Ambiguous product name \"{purl_or_name}\". Matches: {}.",
            matches.join(", ")
        )));
    }
    Ok(Selected {
        purl: Some(purl_identity(&widest.purl)?),
        rules: rules
            .iter()
            .filter(|rule| rule.purl == widest.purl)
            .cloned()
            .collect(),
    })
}

fn select_rules(purl_or_name: &str, custom: Option<&[Arc<Rule>]>) -> Result<Selected, EbbError> {
    if let Some(custom) = custom {
        return select_custom(purl_or_name, custom);
    }
    if purl_or_name.to_lowercase().starts_with("pkg:") {
        let identity = purl_identity(&normalize_purl(purl_or_name)?)?;
        return Ok(Selected {
            purl: Some(identity),
            rules: resolve_candidate_rules(purl_or_name)?,
        });
    }
    match resolve_candidate_rules(purl_or_name) {
        Ok(rules) => Ok(Selected {
            purl: rules.first().map(|r| purl_identity(&r.purl)).transpose()?,
            rules,
        }),
        Err(error) if error.message.starts_with("Unknown product ") => Ok(Selected {
            purl: None,
            rules: Vec::new(),
        }),
        Err(error) => Err(error),
    }
}

#[derive(Clone)]
struct Candidate<'a> {
    rule: &'a Rule,
    lower: String,
    scheme: String,
    vers: String,
    deadline: Option<String>,
    /// Start day of one line inside a grouped rule.
    start: Option<String>,
}

type Lines<'a> = IndexMap<String, Candidate<'a>>;

/// Keeps the more serious, then earlier, then lower-id candidate for a line.
fn choose_line<'a>(lines: &mut Lines<'a>, id: String, candidate: Candidate<'a>, as_of: &str) {
    let Some(current) = lines.get_mut(&id) else {
        lines.insert(id, candidate);
        return;
    };
    let rank = |found: &Candidate| {
        seriousness(effective_event(
            found.rule,
            found.deadline.as_deref(),
            as_of,
        ))
    };
    let date = |found: &Candidate| {
        found
            .deadline
            .clone()
            .unwrap_or_else(|| "9999-12-31".to_owned())
    };
    let order = rank(&candidate)
        .cmp(&rank(current))
        .then_with(|| js_cmp(&date(&candidate), &date(current)))
        .then_with(|| js_cmp(&candidate.rule.id, &current.rule.id));
    if order == Ordering::Less {
        *current = candidate;
    }
}

/// `Number(part)`, and whether it is a safe integer.
fn safe_integer(part: &str) -> Option<i64> {
    let text = part.trim();
    let number: f64 = if text.is_empty() {
        0.0
    } else {
        text.parse().ok()?
    };
    (number.is_finite() && number.fract() == 0.0 && number.abs() <= 9_007_199_254_740_991.0)
        .then_some(number as i64)
}

/// A grouped rule records per-line start days under `x-release-line.lines`.
fn line_start(rule: &Rule, line: &str) -> Option<String> {
    rule.raw["x-release-line"]["lines"][line]["releaseDate"]
        .as_str()
        .filter(|day| parse_day(day).is_some())
        .map(str::to_owned)
}

fn line_deadlines(rule: &Rule) -> Option<&Map<String, Value>> {
    ["releaseLineDeadlines", "x-release-line-deadlines"]
        .into_iter()
        .find_map(|key| rule.raw.get(key).filter(|value| !value.is_null()))?
        .as_object()
}

fn add_dated_lines<'a>(rule: &'a Rule, lines: &mut Lines<'a>, as_of: &str) -> Result<(), EbbError> {
    let Some(deadlines) = line_deadlines(rule).filter(|d| !d.is_empty()) else {
        return Ok(());
    };
    let scheme = parse_vers(&rule.vers)?.scheme;
    let entries = js_entries(deadlines);
    for (line, deadline) in &entries {
        let mut parts = line.split('.').map(safe_integer);
        let Some(Some(major)) = parts.next() else {
            continue;
        };
        let Some(deadline) = deadline.as_str().filter(|day| parse_day(day).is_some()) else {
            continue;
        };
        let minor = parts.next();
        let mixed = || {
            entries.iter().any(|(key, day)| {
                key.starts_with(&format!("{major}.")) && js_string(Some(*day)) != deadline
            })
        };
        let (id, lower, upper) = match minor {
            None if mixed() => continue,
            None => (
                format!("{major}.x"),
                format!("{major}.0.0"),
                format!("{}.0.0", major + 1),
            ),
            Some(None) => continue,
            Some(Some(minor)) => (
                (*line).clone(),
                format!("{major}.{minor}.0"),
                format!("{major}.{}.0", minor + 1),
            ),
        };
        let vers = format!("vers:{scheme}/>={lower}|<{upper}");
        if rule_covers_line_range(&rule.vers, &vers)? {
            let candidate = Candidate {
                rule,
                lower,
                scheme: scheme.clone(),
                vers,
                deadline: Some(deadline.to_owned()),
                start: line_start(rule, line),
            };
            choose_line(lines, id, candidate, as_of);
        }
    }
    Ok(())
}

fn digits(text: &str) -> bool {
    !text.is_empty() && text.bytes().all(|b| b.is_ascii_digit())
}

fn missing_line_ids(ids: &[&str]) -> Vec<String> {
    let mut majors: Vec<i64> = Vec::new();
    let mut families: IndexMap<String, Vec<i64>> = IndexMap::new();
    for id in ids {
        if *id == "*" {
            continue;
        }
        if let Some(major) = id.strip_suffix(".x").filter(|major| digits(major)) {
            majors.extend(major.parse::<i64>());
            continue;
        }
        let (family, step) = id.rsplit_once('.').unwrap_or(("", id));
        match safe_integer(step) {
            Some(step) if !family.is_empty() => {
                families.entry(family.to_owned()).or_default().push(step);
            }
            _ => {}
        }
    }
    let mut missing = Vec::new();
    let mut sequences = vec![(majors, String::new(), ".x")];
    sequences.extend(
        families
            .into_iter()
            .map(|(family, steps)| (steps, format!("{family}."), "")),
    );
    for (mut steps, prefix, suffix) in sequences {
        steps.sort_unstable();
        steps.dedup();
        for pair in steps.windows(2) {
            for number in pair[0] + 1..pair[1] {
                missing.push(format!("{prefix}{number}{suffix}"));
                if missing.len() > MAX_GAP_NOTES {
                    return missing;
                }
            }
        }
    }
    missing
}

/// `localeCompare(…, { numeric: true })` for line ids.
fn numeric_compare(left: &str, right: &str) -> Ordering {
    let (mut a, mut b) = (left, right);
    loop {
        let run = |s: &str| s.find(|c: char| !c.is_ascii_digit()).unwrap_or(s.len());
        let (m, n) = (run(a), run(b));
        if m > 0 && n > 0 {
            match crate::vers::cmp_digits(&a[..m], &b[..n]) {
                Ordering::Equal => (a, b) = (&a[m..], &b[n..]),
                order => return order,
            }
            continue;
        }
        match (a.chars().next(), b.chars().next()) {
            (Some(x), Some(y)) if x == y => {
                (a, b) = (&a[x.len_utf8()..], &b[y.len_utf8()..]);
            }
            _ => return locale_compare(a, b),
        }
    }
}

struct Line {
    id: String,
    status: &'static str,
    end_date: Option<String>,
    lts: bool,
    lower: String,
    scheme: String,
    json: Value,
}

fn recommend(
    lines: &[Line],
    as_of: &str,
    complete: bool,
    lts_only: bool,
) -> Result<(Value, String), EbbError> {
    let none = |reason: &str| Ok((Value::Null, reason.to_owned()));
    let eligible: Vec<&Line> = lines.iter().filter(|l| !lts_only || l.lts).collect();
    if lts_only && eligible.is_empty() {
        return none("No known release line is designated long-term support by its vendor.");
    }
    let mut ending: Vec<&Line> = eligible
        .into_iter()
        .filter(|l| l.status == "ending" && l.end_date.is_some())
        .collect();
    // Stable, so equal dates keep the order of the lines.
    ending.sort_by(|a, b| {
        js_cmp(
            a.end_date.as_deref().unwrap_or_default(),
            b.end_date.as_deref().unwrap_or_default(),
        )
    });
    let Some((latest, end)) = ending
        .last()
        .and_then(|line| Some((line, line.end_date.as_deref()?)))
    else {
        return if lts_only {
            none(
                "No known long-term support release line is still supported with a known end date.",
            )
        } else if lines.is_empty() {
            none("Ebb has no release lines for this component.")
        } else if lines.iter().all(|line| line.status == "ended") {
            none("Every known release line has already ended.")
        } else {
            none("No known release line has an end date, so Ebb recommends none.")
        };
    };
    let id = &latest.id;
    if days_left(Some(end), as_of)?.unwrap_or(0) <= RECOMMEND_AFTER_DAYS {
        return none(&format!(
            "The latest known end date is {end} ({id}), which is within {RECOMMEND_AFTER_DAYS} days, so Ebb recommends no line."
        ));
    }
    let incomplete = if complete {
        ""
    } else {
        " The answer is incomplete."
    };
    let reason = format!("{id} has the latest known end date ({end}).{incomplete}");
    Ok((json!({ "lineId": id, "reason": reason }), reason))
}

/// `20.x` or `1.2`, probed at a version inside it, or at the first version after it.
fn probe(id: &str, next: bool) -> Option<String> {
    let step = i64::from(next);
    if let Some(major) = id.strip_suffix(".x").filter(|major| digits(major)) {
        return Some(format!("{}.0.0", major.parse::<i64>().ok()? + step));
    }
    let mut parts: Vec<&str> = id.split('.').collect();
    if parts.len() < 2 || !parts.iter().all(|part| digits(part)) {
        return None;
    }
    if !next {
        while parts.len() < 3 {
            parts.push("0");
        }
        return Some(parts.join("."));
    }
    let mut numbers: Vec<i64> = parts
        .iter()
        .map(|part| part.parse().ok())
        .collect::<Option<_>>()?;
    *numbers.last_mut()? += 1;
    numbers.resize(numbers.len().max(3), 0);
    let parts: Vec<String> = numbers.iter().map(i64::to_string).collect();
    Some(parts.join("."))
}

fn covers(ranges: &[&str], version: Option<String>) -> bool {
    version.is_some_and(|version| {
        ranges
            .iter()
            .any(|vers| vers_contains_str(vers, &version).unwrap_or(false))
    })
}

/// `below`, `above` or `other`: which side of a range is open.
fn unbounded_kind(vers: &str) -> Result<&'static str, EbbError> {
    let parsed = parse_vers(vers)?;
    let has = |wanted: [Comparator; 2]| {
        parsed
            .constraints
            .iter()
            .any(|c| wanted.contains(&c.comparator))
    };
    let lower = has([Comparator::Greater, Comparator::GreaterOrEqual]);
    let upper = has([Comparator::Less, Comparator::LessOrEqual]);
    Ok(match (lower, upper) {
        (false, true) => "below",
        (true, false) => "above",
        _ => "other",
    })
}

fn evaluate(
    purl_or_name: &str,
    as_of: &str,
    custom: Option<&[Arc<Rule>]>,
    lts_only: bool,
) -> Result<Value, EbbError> {
    let selected = select_rules(purl_or_name, custom)?;
    let release: Vec<&Arc<Rule>> = selected
        .rules
        .iter()
        .filter(|rule| is_component_rule(rule))
        .collect();
    let visible: Vec<&Arc<Rule>> = release
        .iter()
        .copied()
        .filter(|rule| !js_cmp(&rule.provenance.observed_at, as_of).is_gt())
        .collect();
    if visible.is_empty() {
        let note = if selected.rules.is_empty() {
            "Ebb has no rules for this component."
        } else if release.is_empty() {
            "Ebb has rules for this component, but none of them name a release line."
        } else {
            "Ebb has no rules for this component as of this date."
        };
        return Ok(json!({
            "purl": selected.purl,
            "asOf": as_of,
            "lines": [],
            "recommendation": null,
            "reason": "Ebb has no release lines for this component.",
            "complete": false,
            "notes": [note],
        }));
    }

    let mut by_line: Lines = IndexMap::new();
    let (mut below, mut above, mut residual, mut spans) =
        (Vec::new(), Vec::new(), Vec::new(), Vec::new());
    let mut other = false;
    for rule in visible {
        let publisher = rule.provenance.importer.as_deref() == Some("dev-tools");
        let bounds = release_line_from_vers(&rule.vers, publisher)?
            .filter(|bounds| !(bounds.id == "*" && line_deadlines(rule).is_some()));
        let Some(bounds) = bounds else {
            add_dated_lines(rule, &mut by_line, as_of)?;
            residual.push(rule.vers.as_str());
            match unbounded_kind(&rule.vers)? {
                "below" => below.push(rule.id.as_str()),
                "above" => above.push(rule.id.as_str()),
                _ => {
                    other = true;
                    spans.push(rule.vers.as_str());
                }
            }
            continue;
        };
        let candidate = Candidate {
            rule,
            deadline: deadline_for_version(rule, &bounds.lower),
            lower: bounds.lower,
            scheme: bounds.scheme,
            vers: rule.vers.clone(),
            start: None,
        };
        choose_line(&mut by_line, bounds.id, candidate, as_of);
    }

    let mut lines: Vec<Line> = by_line
        .into_iter()
        .map(|(id, chosen)| {
            let deadline = chosen.deadline.as_deref();
            let event = effective_event(chosen.rule, deadline, as_of);
            let status = line_status(event, deadline, as_of);
            let whole = chosen.vers == chosen.rule.vers;
            let lts = whole && chosen.rule.lts == Some(true);
            let release_date = chosen
                .rule
                .release_date
                .clone()
                .filter(|_| whole)
                .or(chosen.start);
            let mut line = Map::new();
            for (key, value) in [
                ("id", json!(id)),
                ("vers", json!(chosen.vers)),
                ("status", json!(status)),
                ("endDate", json!(chosen.deadline)),
                ("ruleId", json!(chosen.rule.id)),
                ("event", json!(event)),
            ] {
                line.insert(key.to_owned(), value);
            }
            put(&mut line, "releaseDate", release_date);
            put(&mut line, "lts", lts.then_some(true));
            Line {
                id,
                status,
                end_date: chosen.deadline,
                lts,
                lower: chosen.lower,
                scheme: chosen.scheme,
                json: line.into(),
            }
        })
        .collect();
    let mut failed = None;
    lines.sort_by(|a, b| {
        if a.id == "*" {
            Ordering::Less
        } else if b.id == "*" {
            Ordering::Greater
        } else if a.scheme == b.scheme {
            version_scheme(&a.scheme)
                .and_then(|scheme| (scheme.compare)(&a.lower, &b.lower))
                .map_or_else(
                    |error| {
                        failed.get_or_insert(error);
                        Ordering::Equal
                    },
                    |order| order.cmp(&0),
                )
        } else {
            numeric_compare(&a.id, &b.id)
        }
    });
    if let Some(error) = failed {
        return Err(error);
    }

    let has_star = lines.iter().any(|line| line.id == "*");
    let ids: Vec<&str> = lines.iter().map(|line| line.id.as_str()).collect();
    let missing = if has_star {
        Vec::new()
    } else {
        missing_line_ids(&ids)
    };
    let newest = lines.last().filter(|_| !has_star).map(|line| &line.id);
    let newer_covered = newest.is_some_and(|id| covers(&residual, probe(id, true)));
    let span_past_newest = newest.is_some_and(|id| covers(&spans, probe(id, true)));
    let complete = has_star || (!lines.is_empty() && missing.is_empty() && !span_past_newest);

    let mut notes: Vec<String> = Vec::new();
    if lines.is_empty() {
        notes.push(
            "Ebb has rules for this component, but none of them name a single release line."
                .to_owned(),
        );
    }
    for id in missing.iter().take(MAX_GAP_NOTES) {
        notes.push(if covers(&residual, probe(id, false)) {
            format!("A rule covers {id}, but not as its own release line.")
        } else {
            format!("No rule covers {id}.")
        });
    }
    if missing.len() > MAX_GAP_NOTES {
        notes.push("Additional gaps in release-line coverage were omitted.".to_owned());
    }
    if !has_star
        && !below.is_empty()
        && let Some(oldest) = lines.first()
    {
        notes.push(format!(
            "Versions older than {} are covered by {} as one open range, not as separate lines.",
            oldest.id,
            below.join(", ")
        ));
    }
    if !above.is_empty() {
        let shown = above[..above.len().min(3)].join(", ");
        let extra = if above.len() > 3 {
            format!(" and {} more", above.len() - 3)
        } else {
            String::new()
        };
        notes.push(format!(
            "A rule covers versions upward without closing the release line ({shown}{extra})."
        ));
    }
    if other {
        notes.push(
            "Some rules name individual versions or a span, not a single release line.".to_owned(),
        );
    }
    if let Some(id) = newest {
        notes.push(if newer_covered {
            format!("A rule covers versions newer than {id}, but not as its own release line.")
        } else {
            format!("Ebb has no rule for versions newer than {id}.")
        });
    }

    let (recommendation, reason) = recommend(&lines, as_of, complete, lts_only)?;
    let lines: Vec<Value> = lines.into_iter().map(|line| line.json).collect();
    Ok(json!({
        "purl": selected.purl,
        "asOf": as_of,
        "lines": lines,
        "recommendation": recommendation,
        "reason": reason,
        "complete": complete,
        "notes": notes,
    }))
}

/// Options for evaluating the release lines of a component.
#[derive(Default)]
pub struct SupportedVersionsOptions<'a> {
    pub as_of: Option<&'a str>,
    pub rules: Option<&'a [Arc<Rule>]>,
    pub lts_only: bool,
}

/// The release lines Ebb can name, and the one with the furthest known end date.
pub fn supported_versions(
    purl_or_name: &str,
    options: &SupportedVersionsOptions,
) -> Result<Value, EbbError> {
    let as_of = match options.as_of {
        Some(as_of) if parse_day(as_of).is_none() => return Err(invalid_date(as_of)),
        Some(as_of) => as_of.to_owned(),
        None => today(),
    };
    evaluate(purl_or_name, &as_of, options.rules, options.lts_only)
}
