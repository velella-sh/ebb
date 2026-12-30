//! Ported from `src/cli/commands/stale.ts`.

use serde_json::Value;

use crate::cli::context::{CommandContext, OutputFormat};
use crate::cli::format::markdown::format_stale_markdown;
use crate::errors::EbbError;
use crate::stale::{StaleOptions, format_stale_text, stale};

pub fn run_stale(context: &mut CommandContext<'_>) -> Result<u8, EbbError> {
    let older_than = context.values.older_than.clone().map(Value::from);
    let soon_within = context.values.within.clone().map(Value::from);
    let result = stale(&StaleOptions {
        as_of: context.values.as_of.as_deref(),
        older_than: older_than.as_ref(),
        soon_within: soon_within.as_ref(),
        ..StaleOptions::default()
    })?;

    match context.format {
        OutputFormat::Json => context.out_json(&result),
        OutputFormat::Markdown => context.out(&format_stale_markdown(&result)),
        _ => context.out(&format_stale_text(&result)),
    }
    Ok(u8::from(result["counts"]["stale"].as_u64() > Some(0)))
}
