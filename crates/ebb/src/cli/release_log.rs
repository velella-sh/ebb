//! Ported from `src/cli/release-log.ts`.

use std::path::Path;

use serde_json::{Value, json};

use crate::cache_paths::default_cache_directory;
use crate::cli::context::{CommandContext, OutputFormat};
use crate::cli::errors::{CliErrorOptions, write_cli_error};
use crate::cli::format::{show, text};
use crate::data_release_log::{RELEASE_LOG_SCHEMA, verify_release_log};
use crate::errors::EbbError;

fn failed(context: &mut CommandContext<'_>, error: &EbbError, about: &str, remedy: &str) -> u8 {
    let options = CliErrorOptions {
        json: context.format == OutputFormat::Json,
        exit: Some(1),
        context: Some(about),
        remedy: Some(remedy),
        ..CliErrorOptions::default()
    };
    write_cli_error(context.io.stderr, error, options)
}

pub fn run_release_log(context: &mut CommandContext<'_>) -> Result<u8, EbbError> {
    let path = Path::new(&default_cache_directory())
        .join("data")
        .join("release-log.jsonl");
    let log = if path.exists() {
        match std::fs::read(&path) {
            Ok(bytes) => String::from_utf8_lossy(&bytes).into_owned(),
            Err(error) => {
                let remedy = "Check that the local release log is readable.";
                return Ok(failed(
                    context,
                    &error.into(),
                    "Failed to read release log",
                    remedy,
                ));
            }
        }
    } else {
        String::new()
    };

    if crate::purl::js_trim(&log).is_empty() {
        if context.format == OutputFormat::Json {
            context.out_json(&json!({ "schemaVersion": RELEASE_LOG_SCHEMA, "releases": [] }));
        } else {
            context.out("No local data release log found.\n");
        }
        return Ok(0);
    }

    let entries = match verify_release_log(&log) {
        Ok(entries) => entries,
        Err(error) => {
            let remedy = "Restore the local release log from a verified data release.";
            return Ok(failed(context, &error, "Invalid release log", remedy));
        }
    };
    let day = |entry: &Value| {
        text(&entry["createdAt"])
            .chars()
            .take(10)
            .collect::<String>()
    };

    let lines: Vec<String> = match context.format {
        OutputFormat::Json => {
            context.out_json(&json!({
                "schemaVersion": RELEASE_LOG_SCHEMA,
                "count": entries.len(),
                "releases": entries,
            }));
            return Ok(0);
        }
        OutputFormat::Markdown => {
            let head = [
                "### Data Release Log\n",
                "| Version | Date | Digest |",
                "| :--- | :--- | :--- |",
            ];
            let rows = entries.iter().map(|e| {
                format!(
                    "| {} | {} | `{}` |",
                    show(&e["version"]),
                    day(e),
                    show(&e["contentDigest"])
                )
            });
            head.map(str::to_owned).into_iter().chain(rows).collect()
        }
        _ => {
            let rows = entries.iter().map(|e| {
                format!(
                    "  {}  {}  {}",
                    show(&e["version"]),
                    day(e),
                    show(&e["contentDigest"])
                )
            });
            std::iter::once("Data releases in local log:".to_owned())
                .chain(rows)
                .collect()
        }
    };
    context.out(&(lines.join("\n") + "\n"));
    Ok(0)
}
