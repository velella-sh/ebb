//! Ported from `src/export/ical.ts`, with `DEFAULT_STATIC_API_BASE_URL` and `purlToApiPath` of `src/api.ts`.

use std::sync::{Arc, LazyLock};

use chrono::{DateTime, SecondsFormat, Utc};
use indexmap::{IndexMap, IndexSet};
use regex::Regex;
use serde_json::Value;

use crate::data::load::{BUNDLED_ECOSYSTEMS, load_ecosystem};
use crate::errors::{EbbError, EbbErrorCode};
use crate::purl::{js_cmp, js_trim, parse_purl};
use crate::registry::{is_calendar_sequence, is_iso_date};
use crate::rule_match::Rule;
use crate::upcoming::{UpcomingOptions, add_days, upcoming};
use crate::validate::js;

pub const DEFAULT_STATIC_API_BASE_URL: &str = "https://velella.sh/ebb/api/v1";

const UID_DOMAIN: &str = "velella.sh";
const OCTET_LIMIT: usize = 75;

/// Selects the lifecycle events and output metadata for an iCalendar export.
#[derive(Default)]
pub struct ToICalOptions<'a> {
    pub ecosystem: Option<&'a [String]>,
    /// Component PURLs. A version keeps only rules whose range contains it.
    pub purl: Option<&'a [String]>,
    /// Window span, as `upcoming` accepts it.
    pub within: Option<&'a Value>,
    pub as_of: Option<&'a str>,
    /// Rules to render. Defaults to the active bundled registries.
    pub rules: Option<&'a [Arc<Rule>]>,
    /// `DTSTAMP` source: a calendar day or an ISO timestamp.
    pub stamp: Option<&'a str>,
    pub name: Option<&'a str>,
    pub base_url: Option<&'a str>,
}

fn as_list(value: Option<&[String]>) -> Vec<String> {
    value
        .into_iter()
        .flatten()
        .map(|item| js_trim(item).to_owned())
        .filter(|item| !item.is_empty())
        .collect()
}

fn bundled(ecosystem: Option<&[String]>) -> Result<Vec<Arc<Rule>>, EbbError> {
    let wanted: IndexSet<String> = as_list(ecosystem)
        .iter()
        .map(|name| name.to_lowercase())
        .collect();
    let mut rules = Vec::new();
    for name in BUNDLED_ECOSYSTEMS {
        if !wanted.is_empty() && !wanted.contains(name) {
            continue;
        }
        let loaded = load_ecosystem(name)?;
        let raw = loaded.document["rules"].as_array();
        for (typed, raw) in loaded.rules.iter().zip(raw.into_iter().flatten()) {
            rules.push(Rule::new(typed.clone(), raw.clone()));
        }
    }
    Ok(rules)
}

pub fn latest_review(rules: &[Arc<Rule>]) -> String {
    let mut latest = "1970-01-01";
    for rule in rules {
        if let Some(reviewed) = rule.raw["provenance"]["reviewedAt"].as_str()
            && reviewed > latest
        {
            latest = reviewed;
        }
    }
    latest.to_owned()
}

/// Escape a TEXT value: backslash, newline, semicolon, comma.
pub fn escape_ical_text(value: &str) -> String {
    value
        .replace('\\', "\\\\")
        .replace("\r\n", "\n")
        .replace('\r', "\n")
        .replace('\n', "\\n")
        .replace(';', "\\;")
        .replace(',', "\\,")
}

/// Fold one content line at 75 octets. UTF-8 characters and `\` escapes stay whole.
pub fn fold_ical_line(line: &str) -> String {
    let bytes = line.as_bytes();
    if bytes.len() <= OCTET_LIMIT {
        return line.to_owned();
    }
    let mut parts = Vec::new();
    let mut start = 0;
    let mut budget = OCTET_LIMIT;
    while start < bytes.len() {
        let mut end = bytes.len().min(start + budget);
        if end < bytes.len() {
            while end > start && !line.is_char_boundary(end) {
                end -= 1;
            }
            if end > start && bytes[end - 1] == b'\\' {
                end -= 1;
            }
            if end == start {
                end = bytes.len().min(start + budget);
                while !line.is_char_boundary(end) {
                    end += 1;
                }
            }
        }
        parts.push(&line[start..end]);
        start = end;
        budget = OCTET_LIMIT - 1;
    }
    parts.join("\r\n ")
}

static STAMP: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(
        r"^[0-9]{4}-[0-9]{2}-[0-9]{2}T(?:[01][0-9]|2[0-3]):[0-5][0-9]:[0-5][0-9](?:\.[0-9]+)?(?:Z|[+-][0-9]{2}:[0-9]{2})$",
    )
    .expect("a pattern")
});

/// A `RangeError` of TypeScript.
fn range_error(message: &str) -> EbbError {
    EbbError::plain(EbbErrorCode::Internal, message)
}

fn normalize_stamp(value: &str) -> Result<String, EbbError> {
    let day: String = value.chars().take(10).collect();
    let real = is_iso_date(&Value::from(day.clone()));
    if value.len() == 10 && real {
        return Ok(format!("{day}T00:00:00.000Z"));
    }
    let parsed = (real && STAMP.is_match(value))
        .then(|| DateTime::parse_from_rfc3339(value).ok())
        .flatten();
    let Some(parsed) = parsed else {
        return Err(range_error(
            "Expected a calendar day or an ISO timestamp with a timezone for stamp.",
        ));
    };
    let normalized = parsed
        .with_timezone(&Utc)
        .to_rfc3339_opts(SecondsFormat::Millis, true);
    let day: String = normalized.chars().take(10).collect();
    if !is_iso_date(&Value::from(day)) {
        return Err(range_error(
            "Stamp is outside the supported calendar date range.",
        ));
    }
    Ok(normalized)
}

fn calendar_sequence(rule: Option<&Arc<Rule>>) -> String {
    let sequence = rule.map(|rule| {
        let own = &rule.raw["calendarSequence"];
        if own.is_null() {
            &rule.raw["x-ical"]["sequence"]
        } else {
            own
        }
    });
    sequence
        .filter(|value| is_calendar_sequence(value))
        .map_or_else(
            || "0".to_owned(),
            |value| crate::registry::js_string(Some(value)),
        )
}

fn decoded(segment: &str) -> String {
    let bytes = segment.as_bytes();
    let mut out = Vec::new();
    let mut at = 0;
    while at < bytes.len() {
        if bytes[at] != b'%' {
            out.push(bytes[at]);
            at += 1;
            continue;
        }
        let hex = segment.get(at + 1..at + 3);
        match hex.and_then(|hex| u8::from_str_radix(hex, 16).ok()) {
            Some(byte) => out.push(byte),
            // `decodeURIComponent` throws, and the segment is kept as written.
            None => return segment.to_owned(),
        }
        at += 3;
    }
    String::from_utf8(out).unwrap_or_else(|_| segment.to_owned())
}

/// The static API path of a component's page.
pub fn purl_to_api_path(purl: &str) -> Result<String, EbbError> {
    if purl.starts_with("pkg:") {
        let parsed = parse_purl(purl)?;
        let mut segments = vec![parsed.kind.clone()];
        if let Some(namespace) = &parsed.namespace {
            segments.extend(namespace.split('/').filter(|s| !s.is_empty()).map(decoded));
        }
        segments.push(decoded(&parsed.name));
        return Ok(format!("{}.json", segments.join("/")));
    }
    let text = js_trim(purl);
    if text.contains('/') {
        return Ok(if text.ends_with(".json") {
            text.to_owned()
        } else {
            format!("{text}.json")
        });
    }
    Ok(format!("npm/{text}.json"))
}

fn component_page(base_url: &str, purl: &str) -> Result<String, EbbError> {
    let mut url = js::url(base_url).ok_or_else(|| range_error("Invalid URL"))?;
    let path: Vec<String> = purl_to_api_path(purl)?
        .split('/')
        .map(js::encode_uri_component)
        .collect();
    url.path = format!("{}/{}", url.path.trim_end_matches('/'), path.join("/"));
    Ok(url.href())
}

fn content_line(name: &str, value: &str) -> String {
    fold_ical_line(&format!("{name}:{}", escape_ical_text(value)))
}

fn text(value: &Value) -> &str {
    value.as_str().unwrap_or_default()
}

fn event_description(rule: Option<&Arc<Rule>>, item: &Value) -> String {
    let mut parts = Vec::new();
    if let Some(summary) = rule.and_then(|rule| rule.raw["summary"].as_str()) {
        parts.push(summary.to_owned());
    }
    let replacement = text(&item["replacement"]);
    if !replacement.is_empty() {
        parts.push(format!("Replacement: {replacement}"));
    }
    parts.push(text(&item["sources"][0]["url"]).to_owned());
    parts.retain(|part| !part.is_empty());
    parts.join("\n")
}

/// One calendar of the deadlines `upcoming` would return for these filters. The same data yields the same bytes.
pub fn to_ical(options: &ToICalOptions<'_>) -> Result<String, EbbError> {
    let owned;
    let rules = match options.rules {
        Some(rules) => rules,
        None => {
            owned = bundled(options.ecosystem)?;
            &owned
        }
    };
    let stamp = options
        .stamp
        .map_or_else(|| latest_review(rules), str::to_owned);
    let data_stamp = normalize_stamp(&stamp)?;
    let as_of = options.as_of.unwrap_or(&data_stamp[..10]);
    let purls = as_list(options.purl);
    let mut result = upcoming(&UpcomingOptions {
        rules: Some(rules),
        as_of: Some(as_of),
        within: options.within,
        ecosystem: options.ecosystem,
        purls: Some(&purls),
    })?;
    let by_id: IndexMap<&str, &Arc<Rule>> =
        rules.iter().map(|rule| (rule.id.as_str(), rule)).collect();
    let within = crate::registry::js_string(result.get("within"));
    let mut items = result["items"]
        .take()
        .as_array()
        .cloned()
        .unwrap_or_default();
    items.sort_by(|a, b| {
        js_cmp(text(&a["deadline"]), text(&b["deadline"]))
            .then_with(|| js_cmp(text(&a["ruleId"]), text(&b["ruleId"])))
    });
    let stamp = format!("{}Z", data_stamp[..19].replace(['-', ':'], ""));
    let base_url = options.base_url.unwrap_or(DEFAULT_STATIC_API_BASE_URL);
    let name = options.name.filter(|name| !name.is_empty()).map_or_else(
        || {
            let mut parts = vec!["Ebb".to_owned()];
            parts.extend(as_list(options.ecosystem));
            parts.extend(purls.clone());
            parts.push(format!("({within})"));
            parts.join(" ")
        },
        str::to_owned,
    );
    let mut lines = vec![
        "BEGIN:VCALENDAR".to_owned(),
        "VERSION:2.0".to_owned(),
        "PRODID:-//Velella//Ebb//EN".to_owned(),
        "CALSCALE:GREGORIAN".to_owned(),
        content_line("NAME", &name),
        content_line("X-WR-CALNAME", &name),
    ];
    for item in &items {
        let rule = by_id.get(text(&item["ruleId"])).copied();
        let deadline = text(&item["deadline"]);
        let day = |date: &str| date.replace('-', "");
        lines.extend([
            "BEGIN:VEVENT".to_owned(),
            content_line("UID", &format!("{}@{UID_DOMAIN}", text(&item["ruleId"]))),
            format!("SEQUENCE:{}", calendar_sequence(rule)),
            format!("DTSTAMP:{stamp}"),
            format!("DTSTART;VALUE=DATE:{}", day(deadline)),
            format!("DTEND;VALUE=DATE:{}", day(&add_days(deadline, 1.0)?)),
            content_line("SUMMARY", text(&item["title"])),
            content_line("DESCRIPTION", &event_description(rule, item)),
            fold_ical_line(&format!(
                "URL:{}",
                component_page(base_url, text(&item["purl"]))?
            )),
            content_line("CATEGORIES", text(&item["event"])),
            "END:VEVENT".to_owned(),
        ]);
    }
    // RFC 5545 requires a component. A VFREEBUSY with no busy periods represents a feed with no deadlines.
    if items.is_empty() {
        lines.extend([
            "BEGIN:VFREEBUSY".to_owned(),
            format!("DTSTAMP:{stamp}"),
            "UID:empty@velella.sh".to_owned(),
            "END:VFREEBUSY".to_owned(),
        ]);
    }
    lines.push("END:VCALENDAR".to_owned());
    Ok(lines.join("\r\n") + "\r\n")
}
