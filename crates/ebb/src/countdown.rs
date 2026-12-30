//! Ported from `src/countdown.ts`.

use std::collections::HashSet;
use std::io::{IsTerminal, Write};

use serde_json::{Value, json};

use crate::errors::EbbError;
use crate::purl::locale_compare;
use crate::registry::{day_number, js_number};

pub const COUNTDOWN_WINDOW_MONTHS: f64 = 24.0;
pub const COUNTDOWN_WINDOW_DAYS: f64 = 730.0;
pub const DEFAULT_COUNTDOWN_LIMIT: usize = 10;
pub const COUNTDOWN_TICK_MS: u64 = 1000;
pub const COUNTDOWN_MAX_TICKS: u32 = 6;
pub const COUNTDOWN_BAR_WIDTH: f64 = 24.0;

const DAY_SECONDS: f64 = 86_400.0;

/// `green`, `yellow`, `red` or `dim`.
pub fn countdown_color(remaining_seconds: f64) -> &'static str {
    if remaining_seconds < 0.0 {
        "dim"
    } else if remaining_seconds > 180.0 * DAY_SECONDS {
        "green"
    } else if remaining_seconds >= 30.0 * DAY_SECONDS {
        "yellow"
    } else {
        "red"
    }
}

fn pad(value: f64) -> String {
    format!("{:0>2}", js_number(value))
}

/// `412d 06h 13m 09s` while time remains, or `ended 37 days ago`.
pub fn format_countdown(remaining_seconds: f64) -> String {
    let seconds = remaining_seconds;
    if seconds < 0.0 {
        let days = (-seconds / DAY_SECONDS).floor();
        let s = if days == 1.0 { "" } else { "s" };
        return format!("ended {} day{s} ago", js_number(days));
    }
    format!(
        "{}d {}h {}m {}s",
        js_number((seconds / DAY_SECONDS).floor()),
        pad(((seconds % DAY_SECONDS) / 3600.0).floor()),
        pad(((seconds % 3600.0) / 60.0).floor()),
        pad(seconds % 60.0)
    )
}

fn text<'a>(value: &'a Value, key: &str) -> &'a str {
    value[key].as_str().unwrap_or_default()
}

/// Seconds from `now` (milliseconds since the epoch) to the start of `date`.
fn remaining(date: &str, now: f64) -> Value {
    day_number(date).map_or(Value::Null, |day| {
        let seconds = ((day as f64 * 86_400_000.0 - now) / 1000.0).floor();
        (seconds as i64).into()
    })
}

fn row(subject: &str, deadline: &str, now: f64, rule_id: &str, location: Value) -> Value {
    json!({
        "subject": subject,
        "deadline": deadline,
        "remainingSeconds": remaining(deadline, now),
        "ruleId": rule_id,
        "location": location,
    })
}

/// One row per subject of the forecast that affects a finding, earliest deadline first.
pub fn build_countdown_rows(forecast: &Value, now: f64, limit: Option<usize>) -> Vec<Value> {
    let mut events: Vec<&Value> = forecast["groups"]
        .as_array()
        .into_iter()
        .flatten()
        .flat_map(|group| group["events"].as_array().into_iter().flatten())
        .filter(|event| event["findings"].as_array().is_some_and(|f| !f.is_empty()))
        .collect();
    events.sort_by(|left, right| {
        ["date", "title", "ruleId"]
            .iter()
            .map(|key| locale_compare(text(left, key), text(right, key)))
            .find(|order| order.is_ne())
            .unwrap_or(std::cmp::Ordering::Equal)
    });
    let mut seen = HashSet::new();
    let mut rows = Vec::new();
    for event in events {
        if !seen.insert(text(event, "title")) {
            continue;
        }
        let finding = &event["findings"][0];
        let mut location = json!({ "path": finding["path"] });
        if let Some(line) = finding.get("line") {
            location["line"] = line.clone();
        }
        rows.push(row(
            text(event, "title"),
            text(event, "date"),
            now,
            text(event, "ruleId"),
            location,
        ));
    }
    rows.truncate(limit.unwrap_or(DEFAULT_COUNTDOWN_LIMIT));
    rows
}

pub fn build_countdown_rows_from_upcoming(
    items: &[Value],
    now: f64,
    limit: Option<usize>,
) -> Vec<Value> {
    let mut seen = HashSet::new();
    let mut rows = Vec::new();
    for item in items {
        let subject = ["title", "purl", "ruleId"]
            .iter()
            .map(|key| text(item, key))
            .find(|value| !value.is_empty())
            .unwrap_or_default();
        if !seen.insert(subject) {
            continue;
        }
        rows.push(row(
            subject,
            text(item, "deadline"),
            now,
            text(item, "ruleId"),
            json!({ "path": text(item, "purl") }),
        ));
    }
    rows.truncate(limit.unwrap_or(DEFAULT_COUNTDOWN_LIMIT));
    rows
}

#[derive(Clone, Copy, Default)]
pub struct CountdownRenderOptions<'a> {
    pub as_of: Option<&'a str>,
    pub bar_width: Option<f64>,
    pub color: bool,
    pub empty_message: Option<&'a str>,
}

fn render_bar(seconds: f64, width: f64, color: bool) -> String {
    let ratio = (seconds / (COUNTDOWN_WINDOW_DAYS * DAY_SECONDS)).clamp(0.0, 1.0);
    let cells = (ratio * width + 0.5).floor() as usize;
    let filled = if color { "█" } else { "#" }.repeat(cells);
    let empty = if color { "░" } else { "." }.repeat((width as usize).saturating_sub(cells));
    if !color {
        return format!("{filled}{empty}");
    }
    let code = match countdown_color(seconds) {
        "dim" => 2,
        "red" => 31,
        "green" => 32,
        _ => 33,
    };
    format!("\u{1b}[{code}m{filled}{empty}\u{1b}[0m")
}

fn units(text: &str) -> usize {
    text.encode_utf16().count()
}

/// The static frame: one header and one line per row.
pub fn render_countdown(rows: &[Value], options: &CountdownRenderOptions) -> String {
    let header = match options.as_of {
        None => "Lifecycle countdown".to_owned(),
        Some(day) => format!("Lifecycle countdown as of {day} (deadlines at 00:00 UTC)"),
    };
    if rows.is_empty() {
        let empty = options
            .empty_message
            .unwrap_or("No dated lifecycle deadlines affect this repository.");
        return format!("{header}\n\n{empty}");
    }
    let width = match options.bar_width {
        Some(width) if width >= 1.0 => width.floor(),
        _ => COUNTDOWN_BAR_WIDTH,
    };
    let seconds = |row: &Value| row["remainingSeconds"].as_f64().unwrap_or(f64::NAN);
    let durations: Vec<String> = rows.iter().map(|r| format_countdown(seconds(r))).collect();
    let subjects = rows.iter().map(|r| units(text(r, "subject"))).max();
    let subject_width = subjects.unwrap_or(0);
    let duration_width = durations.iter().map(|d| units(d)).max().unwrap_or(0);
    let mut lines = vec![header, String::new()];
    for (row, duration) in rows.iter().zip(&durations) {
        let subject = text(row, "subject");
        lines.push(format!(
            "{subject}{}  {}  {}{duration}",
            " ".repeat(subject_width - units(subject)),
            render_bar(seconds(row), width, options.color),
            " ".repeat(duration_width - units(duration)),
        ));
    }
    lines.join("\n")
}

/// The `--json` document.
pub fn render_countdown_json(rows: &[Value], now: f64) -> Result<String, EbbError> {
    let as_of = chrono::DateTime::from_timestamp_millis(now as i64)
        .ok_or_else(|| {
            EbbError::plain(crate::errors::EbbErrorCode::Internal, "Invalid time value")
        })?
        .format("%Y-%m-%dT%H:%M:%S%.3fZ")
        .to_string();
    let document = json!({ "schemaVersion": "ebb.countdown.v1", "asOf": as_of, "rows": rows });
    Ok(format!("{document:#}"))
}

/// The terminal a countdown draws on.
pub trait CountdownIo {
    fn is_tty(&self) -> bool;
    fn write(&mut self, text: &str);
    /// Waits one tick; `false` when the user interrupted.
    fn wait(&mut self, milliseconds: u64) -> bool;
}

/// Standard output. Ctrl-C is left to the default handler, which ends the process with status 130.
struct Stdout;

impl CountdownIo for Stdout {
    fn is_tty(&self) -> bool {
        std::io::stdout().is_terminal()
    }

    fn write(&mut self, text: &str) {
        let mut out = std::io::stdout();
        // A closed pipe ends the output; there is nothing left to report to.
        let _ = out.write_all(text.as_bytes()).and_then(|()| out.flush());
    }

    fn wait(&mut self, milliseconds: u64) -> bool {
        std::thread::sleep(std::time::Duration::from_millis(milliseconds));
        true
    }
}

#[derive(Default)]
pub struct CountdownOptions<'a> {
    pub forecast: Option<&'a Value>,
    /// The items of an `upcoming()` result.
    pub upcoming: Option<&'a [Value]>,
    pub rows: Option<&'a [Value]>,
    pub now: f64,
    pub as_of: &'a str,
    pub limit: Option<usize>,
    pub once: bool,
    pub no_animation: bool,
    pub color: Option<bool>,
}

/// Prints the countdown, redrawing it for six seconds on a terminal. Returns the exit code.
pub fn run_countdown(options: &CountdownOptions) -> Result<i32, EbbError> {
    Ok(run_countdown_with(options, &mut Stdout))
}

pub fn run_countdown_with(options: &CountdownOptions, io: &mut dyn CountdownIo) -> i32 {
    let color = options.color.unwrap_or_else(|| {
        io.is_tty() && std::env::var_os("NO_COLOR").is_none_or(|value| value.is_empty())
    });
    let frame = |elapsed: u32| {
        let now = options.now + f64::from(elapsed) * 1000.0;
        let rows = if let Some(items) = options.upcoming {
            build_countdown_rows_from_upcoming(items, now, options.limit)
        } else if let Some(rows) = options.rows {
            rows.iter()
                .map(|row| {
                    let mut row = row.clone();
                    row["remainingSeconds"] = remaining(text(&row, "deadline"), now);
                    row
                })
                .collect()
        } else if let Some(forecast) = options.forecast {
            build_countdown_rows(forecast, now, options.limit)
        } else {
            Vec::new()
        };
        let render = CountdownRenderOptions {
            as_of: Some(options.as_of),
            color,
            empty_message: options
                .upcoming
                .map(|_| "No upcoming lifecycle deadlines found within this window."),
            ..CountdownRenderOptions::default()
        };
        render_countdown(&rows, &render)
    };

    let first = frame(0);
    io.write(&format!("{first}\n"));
    if !io.is_tty() || options.once || options.no_animation {
        return 0;
    }
    let mut height = first.split('\n').count();
    for tick in 1..=COUNTDOWN_MAX_TICKS {
        if !io.wait(COUNTDOWN_TICK_MS) {
            return 130;
        }
        let next = frame(tick);
        io.write(&format!("\u{1b}[{height}A{next}\n"));
        height = next.split('\n').count();
    }
    0
}
