//! Ported from `src/cli/commands/versions.ts`.

use indexmap::IndexMap;
use serde_json::Value;

use crate::cli::context::{CommandContext, OutputFormat};
use crate::cli::format::list;
use crate::cli::format::versions::{format_versions_markdown, format_versions_text};
use crate::errors::{EbbError, EbbErrorCode};
use crate::pick_version::{SupportedVersionsOptions, supported_versions};
use crate::predict::predictions;
use crate::release_history::release_history_for;

pub fn run_versions(context: &mut CommandContext<'_>) -> Result<u8, EbbError> {
    let Some(purl) = context.positional(1) else {
        return Ok(context.input_error(
            EbbErrorCode::InvalidPurl,
            "Missing package argument.",
            Some("Usage: ebb versions <purl> [--as-of YYYY-MM-DD] [--lts-only]"),
        ));
    };
    let options = SupportedVersionsOptions {
        as_of: context.values.as_of.as_deref(),
        rules: None,
        lts_only: context.values.lts_only,
    };
    let mut output = supported_versions(&purl, &options)?;
    let subject = output["purl"].as_str().map(str::to_owned);
    let as_of = output["asOf"].as_str().unwrap_or_default().to_owned();
    let metadata = release_history_for(subject.as_deref(), Some(&as_of));
    let latest: IndexMap<String, Value> = metadata
        .get("history")
        .map_or(&[][..], |history| list(&history["lines"]))
        .iter()
        .filter_map(|line| Some((line["id"].as_str()?.to_owned(), line.get("latest")?.clone())))
        .collect();
    for (key, value) in metadata {
        output[key] = value;
    }
    for line in output["lines"].as_array_mut().into_iter().flatten() {
        if let Some(version) = line["id"].as_str().and_then(|id| latest.get(id)) {
            let version = version.clone();
            line["latest"] = version;
        }
    }
    let mut predicted = match &subject {
        Some(purl) if !purl.is_empty() => predictions(purl)?,
        _ => Vec::new(),
    };
    predicted.retain(|prediction| {
        let day = prediction["dataVersion"]
            .as_str()
            .unwrap_or_default()
            .replace('.', "-");
        day <= as_of
    });

    match context.format {
        OutputFormat::Json => {
            if !predicted.is_empty() {
                output["predicted"] = predicted.into();
            }
            context.out_json(&output);
        }
        OutputFormat::Markdown => context.out(&format_versions_markdown(&output, &predicted)),
        _ => context.out(&format_versions_text(&output, &predicted, context.colors)),
    }
    Ok(0)
}
