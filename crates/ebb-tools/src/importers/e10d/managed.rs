//! `managed-calendars.ts`, `managed-draft.ts` and `managed/calendars.json`.

use super::super::html::{decode_entities, strip_html};
use super::super::{Context, FetchOptions, Importer, Output, iso_date};
use super::{drafted, is_iso, put, read_json, utc_day, year_after};
use crate::js::{self, re};
use crate::{Error, Result};
use indexmap::{IndexMap, IndexSet};
use serde::Deserialize;
use serde_json::{Value, json};
use std::cmp::Ordering;
use std::path::{Path, PathBuf};
use velella_ebb::validate::js::locale_compare;

pub const CALENDARS_PATH: &str = "tools/importers/managed/calendars.json";

#[derive(Clone, Deserialize, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ScheduleTable {
    pub url: String,
    pub headers: Vec<String>,
    pub mode: String,
    pub start: Option<usize>,
    pub standard: Option<usize>,
    pub extended: Option<usize>,
    #[serde(default)]
    pub qualified_extended: bool,
    pub version_prefix: Option<String>,
    pub columns: Option<usize>,
    pub header_rows: Option<usize>,
}

#[derive(Clone, Deserialize, serde::Serialize)]
pub struct Calendar {
    pub vendor: String,
    pub product: String,
    pub registry: String,
    pub purl: String,
    pub boundary: Option<String>,
    pub scheme: Option<String>,
    pub tables: Vec<ScheduleTable>,
}

#[derive(Clone, Default, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ScheduleRow {
    pub version: String,
    pub url: String,
    pub text: String,
    pub vers: Option<String>,
    pub start: Option<String>,
    pub standard_text: Option<String>,
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    pub recommended: bool,
    pub extended_start: Option<String>,
    pub extended_text: Option<String>,
    pub standard: Option<String>,
    pub extended: Option<String>,
    pub reason: Option<&'static str>,
    pub extended_reason: Option<&'static str>,
}

#[derive(serde::Serialize)]
pub struct CalendarResult<'a> {
    pub calendar: &'a Calendar,
    pub rows: Vec<ScheduleRow>,
}

const MONTHS: [&str; 12] = [
    "january",
    "february",
    "march",
    "april",
    "may",
    "june",
    "july",
    "august",
    "september",
    "october",
    "november",
    "december",
];

pub fn read_calendars(root: &Path) -> Result<Vec<Calendar>> {
    Ok(serde_json::from_value(read_json(
        &root.join(CALENDARS_PATH),
    )?)?)
}

fn table_text(html: &str) -> String {
    let without = js::replace_all(re!(r"<sup\b[^>]*>[\s\S]*?<\/sup\s*>", "i"), html, |_| {
        String::new()
    });
    let squashed = js::squash_space(&decode_entities(&strip_html(&without)));
    js::trim(&squashed).to_owned()
}

type Table = Vec<Vec<String>>;

fn tables_in(html: &str) -> Vec<Table> {
    let open = re!(r"<tr\b[^>]*>", "i");
    js::matches(re!(r"<table\b[^>]*>([\s\S]*?)<\/table\s*>", "i"), html)
        .iter()
        .map(|table| {
            let body = js::group(table, 1);
            // HTML permits an implicit row end before the next row or the end of the table.
            let starts: Vec<(usize, usize)> = js::matches(open, body)
                .iter()
                .filter_map(|found| found.get(0))
                .map(|found| (found.start(), found.end()))
                .collect();
            starts
                .iter()
                .enumerate()
                .map(|(index, &(_, from))| {
                    let to = starts.get(index + 1).map_or(body.len(), |next| next.0);
                    let row = &body[from..to];
                    let row = js::first(re!(r"<\/tr\s*>", "i"), row)
                        .and_then(|end| end.get(0))
                        .map_or(row, |end| &row[..end.start()]);
                    js::matches(re!(r"<t[hd]\b[^>]*>([\s\S]*?)<\/t[hd]\s*>", "i"), row)
                        .iter()
                        .map(|cell| table_text(js::group(cell, 1)))
                        .collect()
                })
                .collect()
        })
        .collect()
}

fn month_index(name: &str) -> Option<usize> {
    let name = name.to_lowercase();
    MONTHS
        .iter()
        .position(|month| *month == name || month[..3] == name)
}

pub fn exact_schedule_day(text: &str) -> Option<String> {
    if is_iso(text) {
        return Some(text.to_owned());
    }
    let (month, day, year);
    if let Some(found) = js::first(re!(r"^([a-z]+) (\d{1,2}), (\d{4})$", "i"), text) {
        (month, day, year) = (
            js::group(&found, 1),
            js::group(&found, 2),
            js::group(&found, 3),
        );
    } else {
        let found = js::first(re!(r"^(\d{1,2})(?: |-)([a-z]+)(?: |-)(\d{4})$", "i"), text)?;
        (day, month, year) = (
            js::group(&found, 1),
            js::group(&found, 2),
            js::group(&found, 3),
        );
    }
    let iso = format!("{year}-{:02}-{day:0>2}", month_index(month)? + 1);
    is_iso(&iso).then_some(iso)
}

/// The last day of a month written as "April 2027".
pub fn month_end(text: &str) -> Option<String> {
    let found = js::first(re!(r"^([a-z]+) (\d{4})$", "i"), text)?;
    let month = month_index(js::group(&found, 1))?;
    let year: i64 = js::group(&found, 2).parse().ok()?;
    utc_day(year, month as i64 + 1, 0).map(|day| day.format("%Y-%m-%d").to_string())
}

fn range(calendar: &Calendar, mode: &str, version: &str) -> Option<String> {
    if ["qualification", "compatibility", "vendor-build"].contains(&mode) {
        return None;
    }
    let parts: Vec<u64> = version
        .split('.')
        .filter_map(|part| part.parse().ok())
        .collect();
    let major = *parts.first()?;
    let minor = parts.get(1).copied();
    if mode != "major" && minor.is_none() {
        return None;
    }
    // Vendors occasionally list a pre-10 PostgreSQL major as two components (for example 9.6).
    let whole = minor.filter(|_| mode != "major" || minor.is_some());
    if calendar.scheme.as_deref() == Some("intdot") {
        return Some(match whole {
            _ if mode == "exact" => format!("vers:intdot/{version}"),
            None => format!("vers:intdot/>={major}|<{}", major + 1),
            Some(minor) => format!("vers:intdot/>={major}.{minor}|<{major}.{}", minor + 1),
        });
    }
    Some(match whole {
        _ if mode == "exact" => format!(
            "vers:semver/{major}.{}.{}",
            minor.unwrap_or(0),
            parts.get(2).copied().unwrap_or(0)
        ),
        None => format!("vers:semver/>={major}.0.0|<{}.0.0", major + 1),
        Some(minor) => format!("vers:semver/>={major}.{minor}.0|<{major}.{}.0", minor + 1),
    })
}

fn version_in(value: &str, mode: &str) -> Option<String> {
    if mode == "vendor-build" {
        let build = re!(r"^\d+(?:\.\d+){1,2}-rds\.\d+\b", "i");
        return js::first(build, value).map(|found| js::group(&found, 0).to_owned());
    }
    let found = js::first(re!(r"(?:^|\s)(\d+(?:\.\d+){0,2})(?![\d.])"), value)?;
    let version = js::group(&found, 1);
    // Named separators in Aurora's table.
    (mode != "exact" || version.contains('.')).then(|| version.to_owned())
}

fn parse_row(
    calendar: &Calendar,
    table: &ScheduleTable,
    cells: &[String],
    allow_month_end: bool,
) -> Result<Option<ScheduleRow>> {
    let cell = |index: usize| cells.get(index).map(String::as_str);
    let first = cell(0).unwrap_or_default();
    if table
        .version_prefix
        .as_ref()
        .is_some_and(|prefix| !first.starts_with(prefix.as_str()))
    {
        return Ok(None);
    }
    let mut version = version_in(first, &table.mode);
    let mut mode = table.mode.as_str();
    let mut interval = None;
    match mode {
        "engine-build" => {
            if !js::test(re!(r"^\d+\.\d+\.\d+\.\d+$"), first) {
                return Ok(None);
            }
            version = Some(first.to_owned());
            mode = "exact";
        }
        "kafka" => {
            let family = js::first(re!(r"^(\d+\.\d+)\.x(?: \(Recommended\))?$"), first)
                .map(|found| js::group(&found, 1).to_owned());
            if family.is_none() && !js::test(re!(r"^\d+\.\d+\.\d+(?:\.\d+)?$"), first) {
                return Ok(None);
            }
            mode = if family.is_some() {
                "major-minor"
            } else {
                "exact"
            };
            version = Some(family.unwrap_or_else(|| first.to_owned()));
        }
        "glue-spark" => {
            if first != "Spark" {
                return Ok(None);
            }
            version = js::first(
                re!(r"^Glue version (\d+\.\d+) \(Spark "),
                cell(1).unwrap_or_default(),
            )
            .map(|found| js::group(&found, 1).to_owned());
        }
        "opensearch" => {
            let Some(span) = js::first(
                re!(r"^OpenSearch versions? (\d+)\.(\d+)(?: to \1\.(\d+))?$"),
                first,
            ) else {
                return Ok(None);
            };
            let low: u64 = js::group(&span, 2).parse().unwrap_or(0);
            let high = span
                .get(3)
                .and_then(|high| high.as_str().parse().ok())
                .unwrap_or(low);
            if high < low {
                return Ok(None);
            }
            version = js::first(re!(r"^OpenSearch versions? "), first)
                .and_then(|found| found.get(0))
                .map(|found| first[found.end()..].to_owned());
            let major = js::group(&span, 1);
            interval = Some(format!(
                "vers:intdot/>={major}.{}|<{major}.{}",
                js::group(&span, 2),
                high + 1
            ));
        }
        _ => {}
    }
    let Some(version) = version.filter(|version| !version.is_empty()) else {
        return Ok(None);
    };
    if cells.len() != table.columns.unwrap_or(table.headers.len()) {
        return Err(Error(format!(
            "{} {version}: unexpected column count at {}",
            calendar.product, table.url
        )));
    }
    let parse_day = |text: Option<&str>| {
        let text = text.unwrap_or_default();
        exact_schedule_day(text).or_else(|| month_end(text).filter(|_| allow_month_end))
    };
    let at = |index: Option<usize>| index.and_then(&cell);
    let standard_text = at(table.standard);
    let extended_text = at(table.extended);
    let us = standard_text
        .filter(|_| table.mode == "glue-spark")
        .and_then(|text| js::first(re!(r"^(\d{1,2})\/(\d{1,2})\/(\d{4})$"), text))
        .map(|found| {
            format!(
                "{}-{:0>2}-{:0>2}",
                js::group(&found, 3),
                js::group(&found, 1),
                js::group(&found, 2)
            )
        });
    let standard = parse_day(us.as_deref().or(standard_text));
    let extended = parse_day(extended_text);
    // Only the provider's current default, recommended line or terminal active engine build.
    let recommended = (calendar.boundary.as_deref() == Some("deprecated")
        && first.ends_with(" (default)"))
        || (calendar.vendor == "heroku" && cell(1) == Some("Available (Default)"))
        || (table.mode == "engine-build"
            && cell(5) == Some("active")
            && cell(7) == Some("TBD")
            && cell(8) == Some("N/A"))
        || ((table.mode == "kafka" || calendar.purl.starts_with("pkg:generic/aws-mq/"))
            && js::test(re!(r" \(recommended\)$", "i"), first));
    let vers = interval.or_else(|| range(calendar, mode, &version));
    let reason = if js::test(re!(r"\(\s*preview", "i"), first) {
        Some("Regional or preview row requires its own scope.")
    } else {
        match table.mode.as_str() {
            "qualification" => {
                Some("Published dates have upgrade, edition, licensing or tier qualifications.")
            }
            "compatibility" => {
                Some("Aurora engine and upstream compatibility versions use different identities.")
            }
            "vendor-build" => {
                Some("Vendor build suffix is outside this product's numeric VERS scheme.")
            }
            _ if standard.is_none() && extended.is_none() => {
                Some("Vendor publishes no exact calendar day.")
            }
            _ => None,
        }
    };
    Ok(Some(ScheduleRow {
        version: if table.mode == "qualification" {
            first.to_owned()
        } else {
            version
        },
        url: table.url.clone(),
        extended_start: (calendar.boundary.as_deref() == Some("deprecated"))
            .then(|| parse_day(cell(3)))
            .flatten(),
        recommended,
        text: cells.join(" | "),
        vers,
        start: table.start.and_then(|_| parse_day(at(table.start))),
        standard_text: standard_text.map(str::to_owned),
        extended_text: extended_text.map(str::to_owned),
        standard,
        extended,
        reason,
        extended_reason: table
            .qualified_extended
            .then_some("Paid tier covers only the vendor's listed eligible minor versions."),
    }))
}

fn parse_calendar<'a>(
    calendar: &'a Calendar,
    pages: &IndexMap<String, Vec<Table>>,
    month_end_sources: &IndexSet<String>,
) -> Result<CalendarResult<'a>> {
    const CHANNELS: &str = "Available|Auto Upgrade|Available|Auto Upgrade|Available|Auto Upgrade|Available|Auto Upgrade";
    let mut rows = Vec::new();
    for schedule in &calendar.tables {
        let mut found = Vec::new();
        for table in pages.get(&schedule.url).map_or(&[][..], Vec::as_slice) {
            if table.first() != Some(&schedule.headers) {
                continue;
            }
            if schedule.header_rows == Some(2)
                && table.get(1).map(|row| row.join("|")).as_deref() != Some(CHANNELS)
            {
                return Err(Error(format!(
                    "{}: release-channel headers changed at {}",
                    calendar.product, schedule.url
                )));
            }
            for cells in table.iter().skip(schedule.header_rows.unwrap_or(1)) {
                let month_end = month_end_sources.contains(&schedule.url);
                found.extend(parse_row(calendar, schedule, cells, month_end)?);
            }
        }
        if found.is_empty() {
            return Err(Error(format!(
                "{}: expected calendar table or product rows missing at {}",
                calendar.product, schedule.url
            )));
        }
        rows.extend(found);
    }
    Ok(CalendarResult { calendar, rows })
}

/// Offline replay of a vendor response, including Azure's explicit month-end policy.
pub fn replay_managed_calendar<'a>(
    calendar: &'a Calendar,
    sources: &IndexMap<String, String>,
) -> Result<CalendarResult<'a>> {
    const POLICY: &str = "Unless an explicit date is provided, the End of Life (EOL) date is the last day of the specified month.";
    let month_end_sources = sources
        .iter()
        .filter(|(_, body)| {
            calendar.purl == "pkg:generic/azure-aks" && table_text(body).contains(POLICY)
        })
        .map(|(url, _)| url.clone())
        .collect();
    let pages = sources
        .iter()
        .map(|(url, html)| (url.clone(), tables_in(html)))
        .collect();
    parse_calendar(calendar, &pages, &month_end_sources)
}

pub fn read_managed_schedules<'a>(
    vendor: &str,
    context: &dyn Context,
    calendars: &'a [Calendar],
) -> Result<Vec<CalendarResult<'a>>> {
    let selected: Vec<&Calendar> = calendars.iter().filter(|c| c.vendor == vendor).collect();
    let urls: IndexSet<&String> = selected
        .iter()
        .flat_map(|calendar| calendar.tables.iter().map(|table| &table.url))
        .collect();
    let options = FetchOptions {
        accept: Some("text/html".to_owned()),
        ..FetchOptions::default()
    };
    let mut pages = IndexMap::new();
    for url in urls {
        pages.insert(url.clone(), tables_in(&context.fetch_text(url, &options)?));
    }
    selected
        .into_iter()
        .map(|calendar| parse_calendar(calendar, &pages, &IndexSet::new()))
        .collect()
}

/// `left.localeCompare(right, "en", { numeric: true })`.
fn version_compare(left: &str, right: &str) -> Ordering {
    let chunks = |text: &str| -> Vec<String> {
        js::matches(re!(r"\d+|\D+"), text)
            .iter()
            .map(|found| js::group(found, 0).to_owned())
            .collect()
    };
    let (a, b) = (chunks(left), chunks(right));
    for (x, y) in a.iter().zip(&b) {
        let digits = |t: &str| t.bytes().all(|c| c.is_ascii_digit());
        let order = if digits(x) && digits(y) {
            let (x, y) = (x.trim_start_matches('0'), y.trim_start_matches('0'));
            x.len().cmp(&y.len()).then_with(|| x.cmp(y))
        } else {
            locale_compare(x, y)
        };
        if order.is_ne() {
            return order;
        }
    }
    a.len().cmp(&b.len())
}

fn next_supported_line<'a>(
    rows: &'a [ScheduleRow],
    current: &ScheduleRow,
    today: &str,
    after_year: &str,
) -> Option<&'a ScheduleRow> {
    let parts = |version: &str| version.split('.').count();
    rows.iter()
        .filter(|row| {
            row.reason.is_none()
                && row.vers.as_ref().is_some_and(|v| v.contains("/>="))
                && parts(&row.version) == parts(&current.version)
                && row.start.as_deref().is_some_and(|start| start <= today)
                && row.standard.as_deref().is_some_and(|end| end > after_year)
                && version_compare(&row.version, &current.version).is_gt()
        })
        .min_by(|left, right| version_compare(&left.version, &right.version))
}

/// Rules of one registry's calendars, with what was not drafted.
pub fn draft_managed_rules(
    results: &[CalendarResult],
    context: &dyn Context,
) -> Result<(Vec<Value>, Vec<String>)> {
    let mut rules: IndexMap<String, Value> = IndexMap::new();
    let mut notes: IndexSet<String> = IndexSet::new();
    let today = iso_date(context.now());
    let after_year = year_after(context.now());

    for CalendarResult { calendar, rows } in results {
        let defaults: Vec<&ScheduleRow> = rows
            .iter()
            .filter(|row| {
                row.recommended
                    && row.vers.is_some()
                    && row
                        .standard
                        .as_deref()
                        .is_none_or(|end| end > today.as_str())
            })
            .collect();
        let target = defaults.first().filter(|_| defaults.len() == 1);
        let boundary_kind = calendar.boundary.as_deref();
        for row in rows {
            let prefix = format!("{} {}", calendar.product, row.version);
            let vers = match (&row.vers, row.reason) {
                (Some(vers), None) => vers,
                _ => {
                    notes.insert(format!(
                        "{prefix}: {}",
                        row.reason.unwrap_or("No unambiguous range.")
                    ));
                    continue;
                }
            };
            if let Some(reason) = row.extended_reason {
                notes.insert(format!("{prefix}: {reason}"));
            }
            for (phase, deadline) in [("standard", &row.standard), ("extended", &row.extended)] {
                let Some(deadline) = deadline else { continue };
                let extended = phase == "extended";
                if extended && row.extended_reason.is_some() {
                    continue;
                }
                let minimum = if vers.contains("/>=") {
                    vers.split(">=")
                        .nth(1)
                        .and_then(|rest| rest.split('|').next())
                } else {
                    vers.split('/').nth(1)
                }
                .unwrap_or_default();
                let label = match boundary_kind {
                    _ if extended => "extended support",
                    Some("deprecated") => "deprecation",
                    Some("end-of-life") => "end of life",
                    _ => "standard support",
                };
                let boundary = if boundary_kind.is_some() {
                    label.to_owned()
                } else {
                    format!("end of {label}")
                };
                let event = match boundary_kind {
                    _ if extended => "end-of-extended-support",
                    Some("deprecated") => "deprecated",
                    _ if *deadline > today => "scheduled-end-of-life",
                    Some(kind) => kind,
                    None => "end-of-support",
                };
                let replacement = (!extended)
                    .then(|| next_supported_line(rows, row, &today, &after_year))
                    .flatten();
                let component = calendar
                    .purl
                    .replacen("pkg:generic/", "", 1)
                    .replace('/', ".");
                let kind = if extended {
                    phase
                } else {
                    boundary_kind.unwrap_or(phase)
                };
                let id = format!("{}.managed.{component}.{minimum}.{kind}", calendar.registry);
                let source = json!({
                    "title": format!("{} calendar, {}: {label}", calendar.product, row.version),
                    "url": row.url,
                });
                if let Some(earlier) = rules.get_mut(&id) {
                    if earlier["deadline"] != deadline.as_str() {
                        return Err(Error(format!(
                            "{prefix}: conflicting {label} dates ({}, {deadline}).",
                            earlier["deadline"].as_str().unwrap_or_default()
                        )));
                    }
                    if let Some(sources) = earlier["sources"].as_array_mut()
                        && !sources.iter().any(|s| s["url"] == source["url"])
                    {
                        sources.push(source);
                    }
                    continue;
                }
                let article = if boundary_kind.is_some() { "" } else { "the " };
                let lists = if boundary_kind.is_some() {
                    boundary.clone()
                } else {
                    format!("{label} boundary")
                };
                let mut rule = json!({
                    "id": id,
                    "ecosystem": calendar.registry,
                    "purl": calendar.purl,
                    "vers": vers,
                    "event": event,
                    "title": format!("{prefix} reaches {article}{boundary}"),
                    "summary": format!("{} lists {deadline} as the {lists} for {}.", calendar.product, row.version),
                    "severity": if *deadline > today || extended { "low" } else { "high" },
                    "deadline": deadline,
                    "sources": [source],
                    "confidence": "likely",
                    "confidenceNote": "The provider calendar supplies the date. Corroboration is pending.",
                });
                put(
                    &mut rule,
                    "replacements",
                    target
                        .and_then(|target| Some((target, target.vers.as_ref()?)))
                        .filter(|(_, to)| *to != vers)
                        .map(|(target, to)| {
                            json!([{
                                "purl": calendar.purl,
                                "vers": to,
                                "name": format!("{} {}", calendar.product, target.version),
                                "kind": "upgrade",
                                "note": "Check the provider's required intermediate upgrades before migrating.",
                            }])
                        }),
                );
                put(
                    &mut rule,
                    "replacement",
                    replacement.map(|next| {
                        format!("Plan an upgrade to {} {}.", calendar.product, next.version)
                    }),
                );
                rules.insert(id, rule);
            }
        }
    }
    let mut notes: Vec<String> = notes.into_iter().collect();
    notes.sort_by(|a, b| js::cmp(a, b));
    Ok((rules.into_values().collect(), notes))
}

pub struct Managed {
    id: String,
    vendor: &'static str,
    registry: &'static str,
    description: String,
    root: PathBuf,
}

impl Importer for Managed {
    fn id(&self) -> &str {
        &self.id
    }
    fn ecosystem(&self) -> &str {
        self.registry
    }
    fn provenance_method(&self) -> &str {
        "upstream"
    }
    fn description(&self) -> &str {
        &self.description
    }
    fn import(&self, context: &dyn Context) -> Result<Output> {
        let calendars: Vec<Calendar> = read_calendars(&self.root)?
            .into_iter()
            .filter(|calendar| calendar.registry == self.registry)
            .collect();
        let results = read_managed_schedules(self.vendor, context, &calendars)?;
        let (rules, notes) = draft_managed_rules(&results, context)?;
        Ok(drafted(rules, notes))
    }
}

/// The importer of each vendor and registry, in the manifest's order.
pub fn importers(root: &Path) -> Vec<Box<dyn Importer>> {
    let mut pairs: Vec<(&str, &str)> = ["aws", "google", "azure"]
        .iter()
        .flat_map(|vendor| {
            ["kubernetes", "database"]
                .iter()
                .map(|registry| (*vendor, *registry))
        })
        .collect();
    pairs.push(("heroku", "database"));
    pairs
        .into_iter()
        .map(|(vendor, registry)| {
            Box::new(Managed {
                id: format!("managed-{vendor}-{registry}"),
                vendor,
                registry,
                description: format!("Managed {registry} records from {vendor} vendor calendars"),
                root: root.to_owned(),
            }) as Box<dyn Importer>
        })
        .collect()
}
