//! Ported from `src/cli/commands/check-all.ts`.

use serde_json::{Value, json};

use crate::check_all_core::check_all;
use crate::check_core::CheckOptions;
use crate::cli::confidence::filter_check_all_by_min_confidence;
use crate::cli::context::{CommandContext, OutputFormat};
use crate::cli::format::list;
use crate::cli::format::markdown::format_check_all_markdown;
use crate::cli::format::openmetrics::format_check_all_open_metrics;
use crate::cli::format::text::{TextFormatOptions, format_check_all_text};
use crate::cli::format::timeline::format_timeline_view;
use crate::cli::input::parse_check_all_input;
use crate::cli::line_states::read_line_states;
use crate::cli::severity::should_fail;
use crate::cli::stdin::read_stream;
use crate::cli::{node_fs_error, stdin_is_terminal};
use crate::errors::{EbbError, EbbErrorCode};
use crate::upcoming::today;
use crate::validate::discover::resolve;

fn empty_outcome() -> Value {
    json!({
        "results": [],
        "summary": {
            "total": 0,
            "byStatus": {
                "ok": 0,
                "deprecated": 0,
                "unsupported": 0,
                "end-of-life": 0,
                "removed": 0,
                "scheduled": 0,
                "no-data": 0,
            },
            "byEvent": { "deprecated": 0, "unsupported": 0, "end-of-life": 0, "removed": 0, "scheduled": 0 },
            "errors": 0,
        },
    })
}

fn no_stdin(context: &mut CommandContext<'_>) -> u8 {
    context.input_error(
        EbbErrorCode::PackageFileNotFound,
        "No stdin stream available.",
        Some("Pass a readable file or provide input on stdin."),
    )
}

pub fn run_check_all(context: &mut CommandContext<'_>) -> Result<u8, EbbError> {
    let format = context.format;
    let lines_file = context.values.lines.clone();
    if lines_file.is_some() && !matches!(format, OutputFormat::Text | OutputFormat::Json) {
        let message = "--lines needs text or JSON output.";
        return Ok(context.input_error(EbbErrorCode::Internal, message, None));
    }
    let files: Vec<String> = context.positionals.iter().skip(1).cloned().collect();
    let mut items = Vec::new();

    let from_stdin = files == ["-"] || files.is_empty();
    if from_stdin {
        if files.is_empty() && stdin_is_terminal() {
            return Ok(context.input_error(
                EbbErrorCode::PackageFileNotFound,
                "Missing input file or piped data.",
                Some("Usage: ebb check-all <file...> or cat <file> | ebb check-all"),
            ));
        }
        let Some(stream) = context.io.stdin.as_mut() else {
            return Ok(no_stdin(context));
        };
        items = parse_check_all_input(&read_stream(*stream)?);
    } else {
        let cwd = std::env::current_dir()?;
        for file in &files {
            let path = resolve(&cwd, file.as_ref());
            match std::fs::read(&path) {
                Ok(bytes) => items.extend(parse_check_all_input(&String::from_utf8_lossy(&bytes))),
                Err(error) => {
                    let cause = node_fs_error(&error, &path.display().to_string()).message;
                    return Ok(context.input_error(
                        EbbErrorCode::PackageFileNotFound,
                        format!("Reading file \"{file}\": {cause}"),
                        Some("Check the file path, permissions, and contents."),
                    ));
                }
            }
        }
    }

    let as_of = context.values.as_of.clone();
    if items.is_empty() {
        match format {
            OutputFormat::Json => context.out_json(&empty_outcome()),
            OutputFormat::Openmetrics => {
                let status = context.data_status(as_of.as_deref())?;
                context.out(&format_check_all_open_metrics(
                    &[],
                    &empty_outcome(),
                    &status,
                ));
            }
            _ => context.out("No components found to check.\n"),
        }
        return Ok(0);
    }

    let effective = as_of
        .clone()
        .or_else(|| (format == OutputFormat::Openmetrics).then(today));
    let subjects: Vec<&str> = items.iter().map(|item| item.purl.as_str()).collect();
    let line_states = lines_file
        .as_deref()
        .map(|file| read_line_states(file, &subjects))
        .transpose()?;
    let options = CheckOptions {
        line_states: line_states.as_deref(),
        ..CheckOptions::on(effective.as_deref())
    };
    let outcome = filter_check_all_by_min_confidence(
        check_all(&items, &options),
        context.min_confidence.as_deref(),
    );
    let status = context.data_status(as_of.as_deref())?;

    match format {
        OutputFormat::Json => {
            let mut report = outcome.clone();
            // The composite GitHub Action renders its summary from the same evaluation.
            if std::env::var("EBB_ACTION_CONTEXT").is_ok_and(|value| value == "1") {
                report["items"] = serde_json::to_value(&items).expect("items serialize");
                report["dataStatus"] = serde_json::to_value(&status).expect("a status serializes");
            }
            context.out_json(&report);
        }
        OutputFormat::Markdown => context.out(&format_check_all_markdown(
            &items,
            &outcome,
            Some(&status),
            as_of.as_deref(),
        )),
        OutputFormat::Openmetrics => {
            context.out(&format_check_all_open_metrics(&items, &outcome, &status));
        }
        _ => {
            let options = TextFormatOptions {
                colors: context.colors,
                data_status: Some(&status),
                as_of: as_of.as_deref(),
            };
            context.out(&format_check_all_text(&items, &outcome, &options));
            if line_states.is_some() {
                context.out(&format_timeline_view(&items, list(&outcome["results"])));
            }
        }
    }

    let summary = &outcome["summary"];
    let any = |status: &str| summary["byStatus"][status].as_u64() > Some(0);
    let worst = if summary["errors"].as_u64() > Some(0) {
        "error"
    } else {
        [
            "removed",
            "end-of-life",
            "unsupported",
            "deprecated",
            "scheduled",
        ]
        .into_iter()
        .find(|status| any(status))
        .unwrap_or("ok")
    };
    Ok(u8::from(should_fail(worst, &context.fail_on)))
}
