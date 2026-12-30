//! Ported from `src/cli/commands/as-of.ts`.

use std::collections::HashSet;

use crate::as_of::as_of;
use crate::cli::confidence::filter_result_by_min_confidence;
use crate::cli::context::{CommandContext, OutputFormat};
use crate::cli::format::markdown::format_check_markdown;
use crate::cli::format::text as value_text;
use crate::cli::format::text::{TextFormatOptions, format_check_text};
use crate::cli::input::extract_purl_and_version;
use crate::cli::severity::should_fail;
use crate::errors::{EbbError, EbbErrorCode};

pub fn run_as_of(context: &mut CommandContext<'_>) -> Result<u8, EbbError> {
    let (Some(date), Some(purl_arg)) = (context.positional(1), context.positional(2)) else {
        return Ok(context.input_error(
            EbbErrorCode::InvalidDate,
            "Missing arguments.",
            Some("Usage: ebb as-of <YYYY-MM-DD> <purl> [version]"),
        ));
    };
    let (purl, version) = extract_purl_and_version(&purl_arg, context.positional(3).as_deref());
    let Some(version) = version.filter(|v| !v.is_empty()) else {
        let message = format!("Version is required for \"{purl_arg}\".");
        return Ok(context.input_error(EbbErrorCode::InvalidVersion, message, None));
    };

    let raw = as_of(&date, None)?.check(&purl, &version)?;
    let result = filter_result_by_min_confidence(raw, context.min_confidence.as_deref());
    let status = context.data_status(Some(&date))?;

    match context.format {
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
            let options = TextFormatOptions {
                colors: context.colors,
                data_status: Some(&status),
                as_of: None,
            };
            let text = format_check_text(&purl, &version, &result, &options, &HashSet::new());
            context.out(&text);
        }
    }

    Ok(u8::from(should_fail(
        value_text(&result["status"]),
        &context.fail_on,
    )))
}
