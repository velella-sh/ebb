//! Counts for one run: numbers only, no URLs, no bodies. Ported from `tools/importers/kit/{summary,metrics}.ts`.

use super::{Context, FetchOptions};
use crate::{Error, Result, output};
use chrono::{DateTime, Utc};
use serde::Serialize;
use serde_json::{Value, json};
use std::path::Path;
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::Instant;

/// Counts each successful read.
pub struct Counting<'a> {
    inner: &'a dyn Context,
    pub requests: AtomicU64,
    pub bytes: AtomicU64,
}

impl<'a> Counting<'a> {
    pub fn new(inner: &'a dyn Context) -> Self {
        Self {
            inner,
            requests: AtomicU64::new(0),
            bytes: AtomicU64::new(0),
        }
    }
}

impl Context for Counting<'_> {
    fn now(&self) -> DateTime<Utc> {
        self.inner.now()
    }

    fn fetch_text(&self, url: &str, options: &FetchOptions) -> Result<String> {
        self.requests.fetch_add(1, Ordering::Relaxed);
        let text = self.inner.fetch_text(url, options)?;
        self.bytes.fetch_add(text.len() as u64, Ordering::Relaxed);
        Ok(text)
    }
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RunSummary {
    pub version: u8,
    pub importer: String,
    pub ecosystem: String,
    pub observed_at: String,
    pub requests: u64,
    pub bytes: u64,
    pub candidates: u64,
    pub drafts: u64,
    // Later stages fill the outcome counts.
    pub promoted: u64,
    pub carried: u64,
    pub quarantined: u64,
    pub failed_gates: u64,
}

pub fn summarize(drafts: &Value, requests: u64, bytes: u64) -> RunSummary {
    let text = |name: &str| drafts[name].as_str().unwrap_or_default().to_owned();
    let length = |value: &Value| value.as_array().map_or(0, |list| list.len() as u64);
    let drafted = length(&drafts["rules"]) + length(&drafts["supportContext"]["claims"]);
    RunSummary {
        version: 1,
        importer: text("importer"),
        ecosystem: text("ecosystem"),
        observed_at: text("observedAt"),
        requests,
        bytes,
        candidates: drafts["observedPurls"]
            .as_array()
            .map_or(drafted, |purls| purls.len() as u64),
        drafts: drafted,
        promoted: 0,
        carried: 0,
        quarantined: 0,
        failed_gates: 0,
    }
}

pub fn write_summary(path: &Path, summary: &RunSummary) -> Result<()> {
    output::write_file(path, output::json_text(summary)?)
}

/// Measures the actual HTTP attempts, even when the draft does not finish.
pub fn measure_http_run<T>(
    path: Option<&Path>,
    importer: &str,
    selection: Option<&str>,
    requests: impl Fn() -> u64,
    run: impl FnOnce() -> Result<T>,
) -> Result<T> {
    let start = Instant::now();
    let result = run();
    let Some(path) = path else { return result };
    let measured = output::json_text(&json!({
        "version": 1,
        "importers": [importer],
        "selection": selection,
        "requests": requests(),
        "durationMs": (start.elapsed().as_secs_f64() * 1000.0).round() as u64,
        "failed": result.is_err(),
    }))?;
    output::write_file(path, measured).map_err(|error| Error(error.0))?;
    result
}
