//! Ported from `src/cli/commands/rules.ts`.

use serde_json::Value;

use crate::cli::context::{CommandContext, OutputFormat};
use crate::cli::format::markdown::format_rules_markdown;
use crate::cli::format::text::format_rules_text;
use crate::data_update::rule_output::rule_output;
use crate::errors::{EbbError, EbbErrorCode};
use crate::rules_for_core::rules_for;

pub fn run_rules(context: &mut CommandContext<'_>) -> Result<u8, EbbError> {
    let Some(purl) = context.positional(1) else {
        return Ok(context.input_error(
            EbbErrorCode::InvalidPurl,
            "Missing package argument.",
            Some("Usage: ebb rules <purl> [--event <event>]"),
        ));
    };
    let event = context.values.event.as_deref().filter(|e| !e.is_empty());
    let rules = rules_for(&purl, event)?;
    let raw: Vec<&Value> = rules.iter().map(|rule| &rule.raw).collect();

    match context.format {
        OutputFormat::Json => {
            let output: Vec<Value> = raw.iter().map(|rule| rule_output(rule)).collect();
            context.out_json(&output);
        }
        OutputFormat::Markdown => context.out(&format_rules_markdown(&purl, &raw)),
        _ => context.out(&format_rules_text(&purl, &raw)),
    }
    Ok(0)
}
