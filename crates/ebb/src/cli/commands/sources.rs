//! Ported from `src/cli/commands/sources.ts`.

use crate::cli::context::{CommandContext, OutputFormat};
use crate::cli::format::sources::{format_sources_markdown, format_sources_text};
use crate::errors::{EbbError, EbbErrorCode};
use crate::sources_of::{SourcesOfOptions, sources_of};

pub fn run_sources(context: &mut CommandContext<'_>) -> Result<u8, EbbError> {
    let Some(rule_id) = context.positional(1) else {
        return Ok(context.input_error(
            EbbErrorCode::RuleNotFound,
            "Missing rule id argument.",
            Some("Usage: ebb sources <rule-id>"),
        ));
    };
    let options = SourcesOfOptions {
        as_of: context.values.as_of.as_deref(),
        ..SourcesOfOptions::default()
    };
    let result = sources_of(&rule_id, &options)?;

    match context.format {
        OutputFormat::Json => context.out_json(&result),
        OutputFormat::Markdown => context.out(&format_sources_markdown(&result)),
        _ => context.out(&format_sources_text(&result, context.colors)),
    }
    Ok(0)
}
