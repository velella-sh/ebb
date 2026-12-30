//! Ported from `src/cli/commands/recent.ts`.

use serde_json::Value;

use crate::cli::context::{CommandContext, OutputFormat};
use crate::cli::format::markdown::format_recent_markdown;
use crate::cli::format::text::format_recent_text;
use crate::errors::EbbError;
use crate::recent::{RecentOptions, recent};

pub fn run_recent(context: &mut CommandContext<'_>) -> Result<u8, EbbError> {
    let within = context.values.within.clone().map(Value::from);
    let ecosystem = context.values.ecosystem.clone().filter(|e| !e.is_empty());
    let ecosystem = ecosystem.map(|name| [name]);
    let purl = context
        .values
        .purl
        .clone()
        .or_else(|| context.positional(1));
    let purls = purl.filter(|p| !p.is_empty()).map(|purl| [purl]);
    let result = recent(&RecentOptions {
        within: within.as_ref(),
        ecosystem: ecosystem.as_ref().map(<[String; 1]>::as_slice),
        purls: purls.as_ref().map(<[String; 1]>::as_slice),
        as_of: context.values.as_of.as_deref(),
        rules: None,
    })?;

    match context.format {
        OutputFormat::Json => context.out_json(&result),
        OutputFormat::Markdown => context.out(&format_recent_markdown(&result)),
        _ => context.out(&format_recent_text(&result, context.colors)),
    }
    Ok(0)
}
