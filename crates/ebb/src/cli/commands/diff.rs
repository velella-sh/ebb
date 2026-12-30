//! Ported from `src/cli/commands/diff.ts`.

use serde_json::{Map, Value};

use crate::cli::context::{CommandContext, OutputFormat};
use crate::cli::errors::CliErrorOptions;
use crate::diff::{DiffOptions, diff, format_diff_markdown, format_diff_text};
use crate::errors::EbbError;

pub fn run_diff(context: &mut CommandContext<'_>) -> Result<u8, EbbError> {
    let since = context.values.since.clone().filter(|s| !s.is_empty());
    let mut from = context.positionals.get(1).cloned().map(Value::from);
    let mut to = context.positionals.get(2).cloned().map(Value::from);
    if let Some(since) = &since {
        from = Some(since.clone().into());
        to = to.or_else(|| Some("active".into()));
    }
    let ecosystem = context.values.ecosystem.clone().filter(|e| !e.is_empty());
    let options = DiffOptions {
        ecosystem: ecosystem.map(|name| vec![name]),
        since,
        fetch: context.values.fetch,
        ..DiffOptions::default()
    };

    match diff(from.as_ref(), to.as_ref(), &options) {
        Ok(result) => {
            match context.format {
                OutputFormat::Json => context.out_json(&result),
                OutputFormat::Markdown => context.out(&format_diff_markdown(&result)),
                _ => {
                    let text = format_diff_text(&result, Some(context.enable_color));
                    context.out(&(text + "\n"));
                }
            }
            Ok(0)
        }
        Err(error) => Ok(context.report(
            &error,
            CliErrorOptions {
                json: context.json,
                exit: Some(2),
                context: Some("Diff failed"),
                legacy_fields: Some(Map::new()),
                ..CliErrorOptions::default()
            },
        )),
    }
}
