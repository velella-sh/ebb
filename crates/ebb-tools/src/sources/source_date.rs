//! Ported from `tools/sources/source-date.ts`: dates in the forms vendors write them.

use crate::js::{self, re};
use chrono::NaiveDate;
use fancy_regex::{Regex, escape};
use serde::Serialize;
use std::sync::LazyLock;

const MONTHS: [(&str, &str); 12] = [
    ("January", "Jan"),
    ("February", "Feb"),
    ("March", "Mar"),
    ("April", "Apr"),
    ("May", "May"),
    ("June", "Jun"),
    ("July", "Jul"),
    ("August", "Aug"),
    ("September", "Sep"),
    ("October", "Oct"),
    ("November", "Nov"),
    ("December", "Dec"),
];

fn short_pattern(short: &str) -> &str {
    if short == "Sep" { "Sept?" } else { short }
}

/// `Number(text)` for the parts of a date: `None` where JavaScript gives `NaN`.
fn number(text: &str) -> Option<i64> {
    let text = js::trim(text);
    if text.is_empty() {
        return Some(0);
    }
    text.parse().ok()
}

fn date_patterns(iso_date: &str) -> Vec<Regex> {
    let parts: Vec<&str> = iso_date.split('-').collect();
    let [year, padded_month, padded_day] = parts[..] else {
        return Vec::new();
    };
    let (Some(month), Some(day)) = (number(padded_month), number(padded_day)) else {
        return Vec::new();
    };
    let Some(&(long, short)) = usize::try_from(month - 1).ok().and_then(|i| MONTHS.get(i)) else {
        return Vec::new();
    };
    let short = short_pattern(short);
    let named_day = if day < 10 {
        format!("0?{day}")
    } else {
        day.to_string()
    };
    let year = escape(year);
    let (padded_month, padded_day) = (escape(padded_month), escape(padded_day));
    let suffix = "(?:st|nd|rd|th)?";
    [
        (
            format!(r"\b{year}[-/.]{padded_month}[-/.]{padded_day}\b"),
            "",
        ),
        (format!(r"\b{long}\s+{named_day}{suffix},?\s+{year}\b"), "i"),
        (format!(r"\b{named_day}{suffix}\s+{long},?\s+{year}\b"), "i"),
        (
            format!(r"\b{short}\.?\s+{named_day}{suffix},?\s+{year}\b"),
            "i",
        ),
        (
            format!(r"\b{named_day}{suffix}\s+{short}\.?,?\s+{year}\b"),
            "i",
        ),
        (format!(r"\b{day}-{short}-{year}\b"), "i"),
        (format!(r"\b{padded_day}-{short}-{year}\b"), "i"),
        (
            format!(r"\b{padded_day}[-/.]{padded_month}[-/.]{year}\b"),
            "",
        ),
        (format!(r"\b{day}[-/.]{month}[-/.]{year}\b"), ""),
    ]
    .iter()
    .map(|(pattern, flags)| js::known(pattern, flags))
    .collect()
}

/// Whether HTML or plain text contains the ISO date in any common form.
pub fn contains_date(text: &str, iso_date: &str) -> bool {
    if text.is_empty() || iso_date.is_empty() {
        return false;
    }
    let patterns = date_patterns(iso_date);
    if patterns.is_empty() {
        return false;
    }
    if patterns.iter().any(|pattern| js::test(pattern, text)) {
        return true;
    }
    // Tags and line breaks can split a date.
    let stripped = js::squash_space(&js::replace_all(re!(r"<[^>]*>"), text, |_| " ".into()));
    patterns.iter().any(|pattern| js::test(pattern, &stripped))
}

/// One date read from a vendor's text.
#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct EvidenceDate {
    pub year: i64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub month: Option<u32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub day: Option<u32>,
    pub precision: &'static str,
    pub iso: String,
    pub text: String,
}

static DATE_TOKEN: LazyLock<Regex> = LazyLock::new(|| {
    let names = MONTHS
        .iter()
        .map(|(long, short)| format!(r"(?:{long}|{}\.?)", short_pattern(short)))
        .collect::<Vec<_>>()
        .join("|");
    // Groups: month, day, year | day, month, year | month, year | day, month, year | year, month, day.
    let month_first = format!(r"({names}) +(\d{{1,2}})(?:st|nd|rd|th)?,? +(\d{{4}})");
    let day_first = format!(r"(\d{{1,2}})(?:st|nd|rd|th)?(?: of)?[ -]({names}),?[ -](\d{{4}})");
    let month_year = format!(r"({names}),? +(\d{{4}})");
    let numeric = r"(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})";
    let iso = r"(\d{4})[-/.](\d{2})(?:[-/.](\d{2}))?(?![-/.]\d)";
    js::known(
        &format!(r"\b(?:{month_first}|{day_first}|{month_year}|{numeric}|{iso})\b"),
        "i",
    )
});

fn month_number(text: &str) -> u32 {
    let start = js::prefix(text, 3).to_lowercase();
    MONTHS
        .iter()
        .position(|(_, short)| short.to_lowercase() == start)
        .map_or(0, |at| at as u32 + 1)
}

/// Every valid date in the text. A bare year counts only when it is the entire value.
pub fn evidence_dates(value: &str) -> Vec<EvidenceDate> {
    let text = js::squash_space(value);
    let text = js::trim(&text);
    if js::test(re!(r"^\d{4}$"), text) {
        return vec![EvidenceDate {
            year: text.parse().unwrap_or(0),
            month: None,
            day: None,
            precision: "year",
            iso: text.to_owned(),
            text: text.to_owned(),
        }];
    }
    let mut dates = Vec::new();
    for found in js::matches(&DATE_TOKEN, text) {
        let pick = |indexes: &[usize]| {
            indexes
                .iter()
                .find_map(|&i| found.get(i))
                .map(|group| group.as_str())
        };
        let year_text = pick(&[3, 6, 8, 11, 12]).unwrap_or_default();
        let month = match pick(&[1, 5, 7]) {
            Some(name) => month_number(name),
            None => pick(&[10, 13]).and_then(|m| m.parse().ok()).unwrap_or(0),
        };
        let year: i64 = year_text.parse().unwrap_or(0);
        if year < 1 || !(1..=12).contains(&month) {
            continue;
        }
        let token = js::group(&found, 0).to_owned();
        let month_iso = format!("{year_text}-{month:02}");
        let Some(day) = pick(&[2, 4, 9, 14]).and_then(|d| d.parse::<u32>().ok()) else {
            dates.push(EvidenceDate {
                year,
                month: Some(month),
                day: None,
                precision: "month",
                iso: month_iso,
                text: token,
            });
            continue;
        };
        if NaiveDate::from_ymd_opt(year as i32, month, day).is_none() {
            continue;
        }
        dates.push(EvidenceDate {
            year,
            month: Some(month),
            day: Some(day),
            precision: "day",
            iso: format!("{month_iso}-{day:02}"),
            text: token,
        });
    }
    dates
}
