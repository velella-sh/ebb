//! Ported from `src/cli/commands/replacement.ts`.

use serde_json::{Map, Value};

use crate::cli::context::{CommandContext, OutputFormat};
use crate::cli::format::markdown::format_replacement_markdown;
use crate::cli::format::present;
use crate::cli::format::text::format_replacement_text;
use crate::cli::input::extract_purl_and_version;
use crate::errors::{EbbError, EbbErrorCode};
use crate::replacement_core::replacement_details;

pub fn run_replacement(context: &mut CommandContext<'_>) -> Result<u8, EbbError> {
    let Some(purl_arg) = context.positional(1) else {
        return Ok(context.input_error(
            EbbErrorCode::InvalidPurl,
            "Missing package argument.",
            Some("Usage: ebb replacement <purl> [version]"),
        ));
    };
    let (purl, version) = extract_purl_and_version(&purl_arg, context.positional(2).as_deref());
    let Some(version) = version.filter(|v| !v.is_empty()) else {
        let message = format!("Version is required for \"{purl_arg}\".");
        return Ok(context.input_error(EbbErrorCode::InvalidVersion, message, None));
    };

    let details = replacement_details(&purl, &version)?;

    match context.format {
        OutputFormat::Json => {
            let mut output = Map::new();
            output.insert("purl".to_owned(), purl.into());
            output.insert("version".to_owned(), version.into());
            output.extend(
                details
                    .as_object()
                    .into_iter()
                    .flatten()
                    .map(|(k, v)| (k.clone(), v.clone())),
            );
            context.out_json(&Value::Object(output));
        }
        OutputFormat::Markdown => {
            context.out(&format_replacement_markdown(&purl, &version, &details));
        }
        _ => context.out(&format_replacement_text(&purl, &version, &details)),
    }

    Ok(u8::from(present(&details["replacement"]).is_none()))
}
