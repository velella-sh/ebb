//! Ported from `src/cli/commands/check.ts`.

use std::collections::HashSet;

use crate::check_core::{
    CheckOptions, check, check_range, resolve_candidate_rules, status_from_matches,
};
use crate::cli::confidence::filter_result_by_min_confidence;
use crate::cli::context::{CommandContext, OutputFormat};
use crate::cli::format::maintenance::maintenance_lines;
use crate::cli::format::markdown::format_check_markdown;
use crate::cli::format::text::{TextFormatOptions, format_check_text};
use crate::cli::format::timeline::format_timeline_view;
use crate::cli::format::{list, present, show, text};
use crate::cli::input::extract_purl_and_version;
use crate::cli::line_states::read_line_states;
use crate::cli::severity::should_fail;
use crate::cpe::{is_cpe_input, resolve_cpe};
use crate::errors::{EbbError, EbbErrorCode};
use crate::types::result::CheckAllItem;

pub fn run_check(context: &mut CommandContext<'_>) -> Result<u8, EbbError> {
    let subcommand = context.first == "check";
    let purl_arg = context.positional(usize::from(subcommand));
    let version_arg = context.positional(1 + usize::from(subcommand));
    let Some(purl_arg) = purl_arg else {
        return Ok(context.input_error(
            EbbErrorCode::InvalidPurl,
            "Missing package argument.",
            Some("Usage: ebb check <identifier> [version]"),
        ));
    };

    let (purl, supplied) = extract_purl_and_version(&purl_arg, version_arg.as_deref());
    let as_of = context.values.as_of.clone();
    let lines_file = context.values.lines.clone();
    let format = context.format;
    let range = supplied.as_deref().filter(|v| v.starts_with("vers:"));
    if lines_file.is_some() {
        if !matches!(format, OutputFormat::Text | OutputFormat::Json) {
            let message = "--lines needs text or JSON output.";
            return Ok(context.input_error(EbbErrorCode::Internal, message, None));
        }
        if range.is_some() {
            let message = "--lines does not apply to a version range.";
            return Ok(context.input_error(EbbErrorCode::Internal, message, None));
        }
    }
    let options = CheckOptions::on(as_of.as_deref());
    if let Some(range) = range {
        // A confidence filter would change which part of the range the rules cover.
        if context
            .min_confidence
            .as_deref()
            .is_some_and(|c| !c.is_empty())
        {
            let message = "--min-confidence does not apply to a version range.";
            return Ok(context.input_error(EbbErrorCode::Internal, message, None));
        }
        let result = check_range(&purl, range, &options)?;
        let matches = list(&result["matches"]);
        if format == OutputFormat::Json {
            context.out_json(&result);
        } else {
            let covered = show(&result["range"]);
            let head = if format == OutputFormat::Markdown {
                format!("`{purl}` `{covered}`")
            } else {
                format!("{purl} {covered}")
            };
            let mut lines = vec![format!("{head}: {}", show(&result["status"]))];
            lines.extend(matches.iter().map(|found| {
                format!(
                    "- {}: {}, {} overlap, {}",
                    show(&found["ruleId"]),
                    show(&found["event"]),
                    show(&found["overlap"]),
                    found["date"].as_str().unwrap_or("no date")
                )
            }));
            context.out(&(lines.join("\n") + "\n"));
        }
        let failed =
            !matches.is_empty() && should_fail(status_from_matches(matches), &context.fail_on);
        return Ok(u8::from(failed));
    }

    let cpe = is_cpe_input(&purl);
    let version = supplied
        .or_else(|| cpe.then(|| resolve_cpe(&purl).version).flatten())
        .filter(|v| !v.is_empty());
    let Some(version) = version else {
        if !cpe {
            let message = format!("Version is required for \"{purl_arg}\".");
            return Ok(context.input_error(EbbErrorCode::InvalidVersion, message, None));
        }
        let result = check(&purl, None, &options)?;
        let status = show(&result["status"]);
        match format {
            OutputFormat::Json => context.out_json(&result),
            OutputFormat::Markdown => context.out(&format!("`{purl}` — {status}\n")),
            _ => context.out(&format!("{purl}: {status}\n")),
        }
        if format != OutputFormat::Json {
            for line in maintenance_lines(&result["unmaintainedEvidence"]) {
                context.out(&format!("- {line}\n"));
            }
        }
        let failed = !list(&result["matches"]).is_empty() && should_fail(&status, &context.fail_on);
        return Ok(u8::from(failed));
    };

    let line_states = lines_file
        .as_deref()
        .map(|file| read_line_states(file, &[&purl]))
        .transpose()?;
    let options = CheckOptions {
        line_states: line_states.as_deref(),
        ..options
    };
    let raw = check(&purl, Some(&version), &options)?;
    let result = filter_result_by_min_confidence(raw, context.min_confidence.as_deref());
    let status = context.data_status(as_of.as_deref())?;

    match format {
        OutputFormat::Json => context.out_json(&result),
        OutputFormat::Markdown => {
            context.out(&format_check_markdown(
                &purl,
                &version,
                &result,
                Some(&status),
            ));
        }
        _ => {
            let undated = list(&result["matches"])
                .iter()
                .any(|found| present(&found["date"]).is_none());
            let mut no_deadline = HashSet::new();
            if undated {
                for rule in resolve_candidate_rules(&purl)? {
                    if rule.raw.get("noDeadline").is_some() {
                        no_deadline.insert(rule.id.clone());
                    }
                }
            }
            let options = TextFormatOptions {
                colors: context.colors,
                data_status: Some(&status),
                as_of: None,
            };
            context.out(&format_check_text(
                &purl,
                &version,
                &result,
                &options,
                &no_deadline,
            ));
            if line_states.is_some() {
                let item = CheckAllItem { purl, version };
                context.out(&format_timeline_view(
                    &[item],
                    std::slice::from_ref(&result),
                ));
            }
        }
    }

    Ok(u8::from(should_fail(
        text(&result["status"]),
        &context.fail_on,
    )))
}
