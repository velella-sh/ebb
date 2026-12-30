//! Ported from `tools/importers/nodejs.ts`: the small importer that proves the runner.

use super::{Context, Drafted, FetchOptions, Importer, Output, fetch_json, iso_date};
use crate::Result;
use chrono::{Datelike, Days, NaiveDate};
use serde_json::{Map, Value, json};
use velella_ebb::registry::is_iso_date;
use velella_ebb::validate::js::locale_compare;

const URL: &str = "https://raw.githubusercontent.com/nodejs/Release/main/schedule.json";

/// Older lines are covered by the hand-written rule `nodejs.runtime.legacy`.
const FIRST_DRAFTED_MAJOR: u64 = 18;

pub struct NodejsSchedule;

struct Line<'a> {
    name: &'a str,
    entry: &'a Value,
    major: Option<u64>,
    minor: Option<u64>,
}

impl Line<'_> {
    fn date(&self, field: &str) -> Option<&str> {
        self.entry
            .get(field)
            .filter(|value| is_iso_date(value))
            .and_then(Value::as_str)
    }

    fn supported_lts(&self, today: &str) -> bool {
        self.major.is_some()
            && self.minor.is_none()
            && self.date("lts").is_some_and(|lts| lts <= today)
            && self.date("end").is_some_and(|end| end > today)
    }
}

fn release(name: &str) -> (Option<u64>, Option<u64>) {
    let digits = |text: &str| {
        (!text.is_empty() && text.bytes().all(|b| b.is_ascii_digit()))
            .then(|| text.parse::<u64>().ok())
            .flatten()
    };
    let Some(rest) = name.strip_prefix('v') else {
        return (None, None);
    };
    match rest.split_once('.') {
        None => (digits(rest), None),
        Some((major, minor)) => match (digits(major), digits(minor)) {
            (Some(major), Some(minor)) => (Some(major), Some(minor)),
            _ => (None, None),
        },
    }
}

fn migration(major: u64) -> Value {
    json!({
        "constraints": [
            "Keep package metadata, local version files, CI matrices, and deployment runtimes on a mutually compatible Node.js release.",
            "Confirm native modules and production dependencies support the target Node.js major.",
        ],
        "steps": [
            {
                "id": "update-runtime-declaration",
                "title": "Update the Node.js declaration",
                "instructions": format!("Raise the reported engines or pinned runtime declaration to Node.js {major} LTS or later."),
                "targets": "declaration",
            },
            {
                "id": "align-runtime-surfaces",
                "title": "Align runtime surfaces",
                "instructions": "Update matching local version files, CI matrices, container images, and deployment configuration.",
                "targets": "all",
            },
        ],
        "verification": [
            { "command": "node --version", "purpose": "Confirm the active Node.js runtime is supported." },
            { "command": "npm run test --if-present", "purpose": "Run the repository test suite on the target runtime when defined." },
            { "command": "npm run build --if-present", "purpose": "Verify the project builds on the target runtime." },
        ],
    })
}

/// `Date.UTC(year + 1, month, day)`: 29 February becomes 1 March.
fn a_year_after(day: NaiveDate) -> Option<NaiveDate> {
    NaiveDate::from_ymd_opt(day.year() + 1, day.month(), 1)?
        .checked_add_days(Days::new(u64::from(day.day0())))
}

fn rule(number: u64, end: &str, scheduled: bool, replacement: Option<u64>) -> Map<String, Value> {
    let (event, title, summary, severity) = if scheduled {
        (
            "scheduled-end-of-life",
            format!("Node.js {number} reaches end-of-life on {end}"),
            format!(
                "Node.js {number} is scheduled to stop receiving security and bug fixes on {end}, according to the Node.js Release Working Group schedule."
            ),
            "low",
        )
    } else {
        (
            "end-of-life",
            format!("Node.js {number} is end-of-life"),
            format!("Node.js {number} no longer receives security or bug fixes."),
            "high",
        )
    };
    let mut rule = Map::new();
    let mut put = |key: &str, value: Value| {
        rule.insert(key.to_owned(), value);
    };
    put("id", json!(format!("nodejs.runtime.eol-{number}")));
    put("ecosystem", json!("nodejs"));
    put("purl", json!("pkg:generic/nodejs"));
    put(
        "vers",
        json!(format!("vers:semver/>={number}.0.0|<{}.0.0", number + 1)),
    );
    put("event", json!(event));
    put("title", json!(title));
    put("summary", json!(summary));
    put("severity", json!(severity));
    if let Some(major) = replacement {
        put(
            "replacement",
            json!(format!("Node.js {major} LTS or later")),
        );
    }
    put("deadline", json!(end));
    put(
        "sources",
        json!([{ "title": "Node.js Release Working Group schedule", "url": URL }]),
    );
    if let Some(major) = replacement {
        put("migration", migration(major));
    }
    put(
        "x-nodejs",
        if scheduled {
            json!({ "major": number, "scheduled": true })
        } else {
            json!({ "major": number })
        },
    );
    rule
}

impl Importer for NodejsSchedule {
    fn id(&self) -> &str {
        "nodejs-schedule"
    }

    fn ecosystem(&self) -> &str {
        "nodejs"
    }

    fn description(&self) -> &str {
        "Node.js release lines that have reached end of life, from the Release Working Group schedule"
    }

    fn import(&self, context: &dyn Context) -> Result<Output> {
        let schedule = fetch_json(context, URL, &FetchOptions::default())?;
        let today = iso_date(context.now());
        let mut notes = Vec::new();

        // "v20" is a release line; "v0.8" is an old 0.x line. Anything else is not understood.
        let mut lines: Vec<Line> = schedule
            .as_object()
            .into_iter()
            .flatten()
            .map(|(name, entry)| {
                let (major, minor) = release(name);
                Line {
                    name,
                    entry,
                    major,
                    minor,
                }
            })
            .collect();
        lines.sort_by(|left, right| match (left.major, right.major) {
            (Some(a), Some(b)) => a
                .cmp(&b)
                .then(left.minor.unwrap_or(0).cmp(&right.minor.unwrap_or(0))),
            (a, b) => a
                .is_none()
                .cmp(&b.is_none())
                .then_with(|| locale_compare(left.name, right.name)),
        });

        // The oldest supported long-term-support line is the safest upgrade target.
        let supported = lines
            .iter()
            .find(|line| line.supported_lts(&today))
            .and_then(|line| line.major);
        if supported.is_none() {
            notes.push("No supported long-term-support line was found, so drafts have no replacement or migration steps.".to_owned());
        }

        // An announced end within a year becomes a scheduled rule (decision 0010).
        let horizon = a_year_after(context.now().date_naive())
            .map(|day| day.format("%Y-%m-%d").to_string())
            .unwrap_or_else(|| today.clone());
        let mut older = Vec::new();
        let mut not_yet = Vec::new();
        let mut rules = Vec::new();
        for line in &lines {
            let name = line.name;
            let Some(number) = line
                .major
                .filter(|major| *major < FIRST_DRAFTED_MAJOR || line.minor.is_none())
            else {
                notes.push(format!(
                    "Skipped {name}: not a release line name this importer understands."
                ));
                continue;
            };
            if number < FIRST_DRAFTED_MAJOR {
                older.push(name);
                continue;
            }
            let Some(end) = line.date("end") else {
                notes.push(format!(
                    "Skipped {name}: the schedule has no valid end date for it."
                ));
                continue;
            };
            let scheduled = end > today.as_str();
            if scheduled && end > horizon.as_str() {
                not_yet.push(format!("{name} (ends {end})"));
                continue;
            }
            // A line that has not ended yet must not recommend itself.
            let replacement = if scheduled {
                lines
                    .iter()
                    .find(|l| l.major.is_some_and(|m| m > number) && l.supported_lts(&today))
                    .and_then(|l| l.major)
            } else {
                supported
            };
            rules.push(rule(number, end, scheduled, replacement));
        }

        if let (Some(first), Some(last)) = (older.first(), older.last()) {
            let one = older.len() == 1;
            let range = if one {
                String::new()
            } else {
                format!(" to {last}")
            };
            notes.push(format!(
                "Skipped {} release line{} older than v{FIRST_DRAFTED_MAJOR} ({first}{range}); the hand-written nodejs.runtime.legacy rule covers {}.",
                older.len(),
                if one { "" } else { "s" },
                if one { "it" } else { "them" },
            ));
        }
        if !not_yet.is_empty() {
            notes.push(format!("Not yet end-of-life: {}.", not_yet.join(", ")));
        }
        Ok(Output::Drafts(Box::new(Drafted {
            rules,
            notes,
            ..Drafted::default()
        })))
    }
}
