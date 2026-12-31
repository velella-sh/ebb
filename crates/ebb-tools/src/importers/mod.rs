//! The importer contract and registry. Ported from `tools/importers/types.ts` and `run.ts`.
//!
//! Importers get every byte through [`Context::fetch_text`], so tests replay recordings and no
//! importer needs its own network code.

pub mod canonical;
pub mod cli;
mod nodejs;
pub mod run;

// One module per remaining E10 package. Each lists its own importers, so parallel packages do not
// edit the same file.
mod e10a;
mod e10b;
mod e10c;
pub mod e10d;
mod e10e;

pub mod checkpoint;
pub mod diff;
pub mod html;
pub mod readable;
pub mod registry_text;
pub mod summary;
pub mod vendor_lines;

use crate::{Error, Result};
use chrono::{DateTime, NaiveDate, Utc};
use indexmap::IndexMap;
use serde::Serialize;
use serde_json::{Map, Value};

/// Origin marker the rule schema requires until the gates assign a reviewer.
pub const DRAFT_REVIEWER: &str = "ebb-importer";

/// Field order is part of the checkpoint key.
#[derive(Clone, Copy, Debug, PartialEq, Serialize)]
#[serde(rename_all = "kebab-case")]
pub enum Redirect {
    /// Reject redirects.
    Error,
    /// Allow one permanent redirect within the original HTTPS origin.
    SameOrigin,
}

#[derive(Clone, Debug, Default, Serialize)]
pub struct FetchOptions {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub redirect: Option<Redirect>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub accept: Option<String>,
    /// Ignore a previously cached response.
    #[serde(skip)]
    pub refresh: bool,
    /// Turns the request into a POST with this body.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub body: Option<String>,
}

pub trait Context: Sync {
    /// The moment of the run. It becomes each draft's `provenance.observedAt`.
    fn now(&self) -> DateTime<Utc>;
    /// The response body; an error unless the response is successful.
    fn fetch_text(&self, url: &str, options: &FetchOptions) -> Result<String>;
}

pub fn fetch_json(context: &dyn Context, url: &str, options: &FetchOptions) -> Result<Value> {
    let text = context.fetch_text(url, options)?;
    serde_json::from_str(&text)
        .map_err(|_| Error(format!("Response from {url} is not valid JSON.")))
}

pub fn iso_date(moment: DateTime<Utc>) -> String {
    moment.format("%Y-%m-%d").to_string()
}

/// The run moment a date stands for.
pub fn noon(day: &str) -> Result<DateTime<Utc>> {
    day.parse::<NaiveDate>()
        .ok()
        .and_then(|day| day.and_hms_opt(12, 0, 0))
        .map(|moment| moment.and_utc())
        .ok_or_else(|| Error::new("--now must be a date (YYYY-MM-DD)."))
}

/// What an importer returns for lifecycle rules: everything but provenance, which the runner stamps.
#[derive(Default)]
pub struct Drafted {
    pub rules: Vec<Map<String, Value>>,
    /// What was skipped or could not be decided, in a stable order.
    pub notes: Vec<String>,
    pub support_context: Option<Value>,
    pub declaration_entries: Option<Value>,
    pub declarations_absent: Option<Value>,
    pub observed_purls: Option<Vec<String>>,
    pub dependency_parents: Option<IndexMap<String, String>>,
    pub source_rows: Option<u64>,
}

pub enum Output {
    Drafts(Box<Drafted>),
    /// Compatibility and image-variant tables are not lifecycle rules.
    Table {
        table: Value,
        notes: Vec<String>,
    },
}

pub trait Importer: Sync {
    /// Lowercase letters, numbers and hyphens: `provenance.importer` and the command-line name.
    fn id(&self) -> &str;
    fn ecosystem(&self) -> &str;
    fn description(&self) -> &str;
    /// `upstream` for documents that publish the lifecycle facts themselves.
    fn provenance_method(&self) -> &str {
        "imported"
    }
    /// The most requests one live run may make.
    fn request_cap(&self) -> u64 {
        100_000
    }
    /// Must not write files or read anything but `context`.
    fn import(&self, context: &dyn Context) -> Result<Output>;
}

pub fn all() -> Vec<Box<dyn Importer>> {
    let mut importers: Vec<Box<dyn Importer>> = vec![Box::new(nodejs::NodejsSchedule)];
    for group in [
        e10a::importers,
        e10b::importers,
        e10c::importers,
        e10d::importers,
        e10e::importers,
    ] {
        importers.extend(group());
    }
    importers
}
