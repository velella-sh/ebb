//! Ported from `tools/vendor-drift/extract.ts`.

use super::content::page_text;
use super::locator::{Locator, Selector, Target};
use crate::js::{self, re};
use crate::sources::check_sources::evaluate_json_pointer;
use crate::sources::source_date::{EvidenceDate, evidence_dates};
use crate::{Error, Result};
use serde::Serialize;
use serde_json::Value;

#[derive(Debug, Serialize)]
#[serde(untagged)]
pub enum Extraction {
    Date { target: Target, date: EvidenceDate },
    Error { target: Target, error: String },
}

struct Cell {
    text: String,
    index: u32,
}

/// The rows of one table; a row ends at its closing tag or where the next one opens.
fn rows(table: &str) -> Vec<Vec<Cell>> {
    let mut rows = Vec::new();
    let mut from = 0;
    while let Ok(Some(open)) = re!(r"<tr\b[^>]*>", "i").find_from_pos(table, from) {
        let Ok(Some(end)) = re!(r"</tr\s*>|<tr\b", "i").find_from_pos(table, open.end()) else {
            from = open.start() + 1;
            continue;
        };
        rows.push(cells(&table[open.end()..end.start()]));
        from = if end.as_str().starts_with("</") {
            end.end()
        } else {
            end.start()
        };
    }
    rows
}

fn cells(row: &str) -> Vec<Cell> {
    let mut index = 0;
    js::matches(re!(r"<t([dh])\b([^>]*)>([^]*?)</t\1\s*>", "i"), row)
        .iter()
        .map(|cell| {
            let start = index;
            let span = js::first(
                re!(r#"\bcolspan\s*=\s*["']?(\d{1,2})\b"#, "i"),
                js::group(cell, 2),
            );
            index += span.map_or(1, |span| js::group(&span, 1).parse().unwrap_or(1).max(1));
            Cell {
                text: page_text(js::group(cell, 3)),
                index: start,
            }
        })
        .collect()
}

struct Table {
    rows: Vec<Vec<Cell>>,
    line: u32,
    date: u32,
}

fn tables_with_columns(content: &str, line_header: &str, date_header: &str) -> Vec<Table> {
    let column = |header: &[Cell], name: &str| {
        let wanted = name.to_lowercase();
        let found: Vec<u32> = header
            .iter()
            .filter(|cell| cell.text.to_lowercase() == wanted)
            .map(|cell| cell.index)
            .collect();
        (found.len() == 1).then(|| found[0])
    };
    js::matches(re!(r"<table\b[^>]*>([^]*?)</table\s*>", "i"), content)
        .iter()
        .filter_map(|table| {
            let mut rows = rows(js::group(table, 1));
            if rows.len() < 2 {
                return None;
            }
            let header = rows.remove(0);
            Some(Table {
                line: column(&header, line_header)?,
                date: column(&header, date_header)?,
                rows,
            })
        })
        .collect()
}

fn cell(row: &[Cell], index: u32) -> Option<&str> {
    row.iter()
        .find(|cell| cell.index == index)
        .map(|cell| cell.text.as_str())
}

/// The row labels of the tables and columns that date extraction reads.
pub fn table_labels(content: &str, line_header: &str, date_header: &str) -> Vec<String> {
    let mut labels = indexmap::IndexSet::new();
    for table in tables_with_columns(content, line_header, date_header) {
        for row in &table.rows {
            labels.extend(cell(row, table.line).map(str::to_owned));
        }
    }
    labels.into_iter().collect()
}

#[derive(Debug, Serialize)]
#[serde(untagged)]
pub enum Located {
    Error {
        target: Target,
        error: String,
    },
    Found {
        target: Target,
        block: String,
        dates: Vec<EvidenceDate>,
    },
}

enum Reader {
    Pointer(Value, String),
    Table(Vec<Table>, String, Option<String>),
    Text(String, String),
}

impl Reader {
    fn new(content: &str, locator: &Locator, policy: Option<&str>) -> Result<Self> {
        Ok(match &locator.selector {
            Selector::JsonPointer { pointer } => Self::Pointer(
                velella_ebb::validate::js::parse(content).map_err(|e| Error(e.message))?,
                pointer.clone(),
            ),
            Selector::HtmlTable {
                line_header,
                date_header,
                date_format,
            } => {
                let tables = tables_with_columns(content, line_header, date_header);
                if tables.is_empty() {
                    return Err(Error(format!(
                        "Missing table headers “{line_header}” and “{date_header}”"
                    )));
                }
                Self::Table(tables, date_header.clone(), date_format.clone())
            }
            Selector::TextNear {
                pattern,
                required_text,
                policy_source,
            } => {
                let text = page_text(content);
                let from_policy = policy_source.as_deref().is_some_and(|s| !s.is_empty());
                if let Some(required) = required_text.as_deref().filter(|r| !r.is_empty()) {
                    let held = if from_policy {
                        page_text(policy.unwrap_or_default()).contains(required)
                    } else {
                        text.contains(required)
                    };
                    if !held {
                        return Err(Error::new("Required vendor policy wording is missing"));
                    }
                }
                Self::Text(text, pattern.clone())
            }
            // TypeScript matches no case and then fails on the missing reader.
            Selector::Unknown => return Err(Error::new("values is not a function")),
        })
    }

    /// The values and their surrounding text for one line.
    fn values(&self, line: &str) -> Result<Vec<(Option<Value>, String)>> {
        Ok(match self {
            Self::Pointer(json, pointer) => {
                let token = line.replace('~', "~0").replace('/', "~1");
                let value = evaluate_json_pointer(json, &pointer.replace("{line}", &token))?;
                vec![(value.cloned(), String::new())]
            }
            Self::Table(tables, date_header, _) => tables
                .iter()
                .flat_map(|table| {
                    table
                        .rows
                        .iter()
                        .filter(|row| cell(row, table.line) == Some(line))
                        .map(move |row| {
                            let value = cell(row, table.date);
                            let block =
                                format!("{line} | {date_header}: {}", value.unwrap_or_default());
                            (value.map(Value::from), block)
                        })
                })
                .collect(),
            Self::Text(text, pattern) => {
                let mut literal = String::new();
                for c in line.chars() {
                    if ".*+?^${}()|[]\\".contains(c) {
                        literal.push('\\');
                    }
                    literal.push(c);
                }
                let pattern =
                    js::try_re(&pattern.replace("{line}", &literal), "i").map_err(Error)?;
                js::matches(&pattern, text)
                    .iter()
                    .map(|found| {
                        let value = found.get(1).or_else(|| found.get(0));
                        (
                            value.map(|v| Value::from(v.as_str())),
                            js::group(found, 0).to_owned(),
                        )
                    })
                    .collect()
            }
        })
    }

    fn table_date(&self, value: String) -> Option<String> {
        let Self::Table(_, _, format) = self else {
            return Some(value);
        };
        match format.as_deref() {
            Some("month-first") => Some(js::replace_all(
                re!(r"^(\d{1,2})/(\d{1,2})/(\d{4})$"),
                &value,
                |m| {
                    format!(
                        "{}/{}/{}",
                        js::group(m, 2),
                        js::group(m, 1),
                        js::group(m, 3)
                    )
                },
            )),
            Some("iso-range-end") => js::first(
                re!(r"^\d{4}-\d{2}-\d{2}\s+[–-]\s+(\d{4}-\d{2}-\d{2})$"),
                &value,
            )
            .map(|found| js::group(&found, 1).to_owned()),
            _ => Some(value),
        }
    }
}

/// The candidate dates of every target of one locator.
pub fn locate(content: &str, locator: &Locator, policy: Option<&str>) -> Result<Vec<Located>> {
    let reader = match Reader::new(content, locator, policy) {
        Ok(reader) => reader,
        Err(error) => {
            return Ok(locator
                .targets
                .iter()
                .map(|target| Located::Error {
                    target: target.clone(),
                    error: error.0.clone(),
                })
                .collect());
        }
    };
    locator
        .targets
        .iter()
        .map(|target| {
            let target = target.clone();
            let mut candidates = reader.values(&target.line)?;
            if candidates.len() != 1 {
                let error = format!(
                    "Expected one matching line for “{}”, found {}",
                    target.line,
                    candidates.len()
                );
                return Ok(Located::Error { target, error });
            }
            let (value, block) = candidates.remove(0);
            let text = match value {
                Some(Value::String(text)) => reader.table_date(text),
                Some(number @ Value::Number(_)) => {
                    Some(velella_ebb::validate::js::stringify(&number, 0))
                }
                _ => None,
            };
            Ok(Located::Found {
                target,
                block,
                dates: text.map(|text| evidence_dates(&text)).unwrap_or_default(),
            })
        })
        .collect()
}

/// Exactly one date for each target, or why not.
pub fn extract(content: &str, locator: &Locator, policy: Option<&str>) -> Result<Vec<Extraction>> {
    Ok(locate(content, locator, policy)?
        .into_iter()
        .map(|located| match located {
            Located::Error { target, error } => Extraction::Error { target, error },
            Located::Found {
                target, mut dates, ..
            } => {
                if dates.len() == 1 {
                    let date = dates.remove(0);
                    Extraction::Date { target, date }
                } else {
                    let error = format!(
                        "Expected one date for “{}”, found {}",
                        target.line,
                        dates.len()
                    );
                    Extraction::Error { target, error }
                }
            }
        })
        .collect())
}
