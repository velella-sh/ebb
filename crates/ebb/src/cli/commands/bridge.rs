//! Ported from `src/cli/commands/bridge.ts`.

use serde_json::Value;

use crate::bridge::grype::read_grype_report;
use crate::bridge::merge::{MergeBridgeOptions, format_bridge_markdown, merge_bridge_report};
use crate::bridge::trivy::read_trivy_report;
use crate::cli::context::{CommandContext, OutputFormat};
use crate::cli::format::{list, text};
use crate::cli::severity::{severity_level, should_fail};
use crate::cli::stdin::read_stream;
use crate::cli::{node_fs_error, stdin_is_terminal};
use crate::errors::{EbbError, EbbErrorCode};
use crate::validate::discover::resolve;

pub fn run_bridge(context: &mut CommandContext<'_>) -> Result<u8, EbbError> {
    let scanner = context.positional(1).map(|name| name.to_lowercase());
    let Some(scanner @ ("trivy" | "grype")) = scanner.as_deref() else {
        return Ok(context.input_error(
            EbbErrorCode::Internal,
            "Expected scanner name: trivy or grype.",
            Some("Usage: ebb bridge <trivy|grype> <report|-> [--format json|markdown] [--fail-on <level>]"),
        ));
    };

    let report = context.positional(2);
    let content = match report.as_deref() {
        Some("-") => None,
        None if !stdin_is_terminal() => None,
        Some(file) => {
            let path = resolve(&std::env::current_dir()?, file.as_ref());
            match std::fs::read(&path) {
                Ok(bytes) => Some(String::from_utf8_lossy(&bytes).into_owned()),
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
        None => {
            return Ok(context.input_error(
                EbbErrorCode::PackageFileNotFound,
                "Missing report input file or piped data.",
                Some("Usage: ebb bridge <trivy|grype> <report|->"),
            ));
        }
    };
    let content = match content {
        Some(content) => content,
        None => match context.io.stdin.as_mut() {
            Some(stream) => read_stream(*stream)?,
            None => {
                return Ok(context.input_error(
                    EbbErrorCode::PackageFileNotFound,
                    "No stdin stream available.",
                    Some("Pass a readable file or provide input on stdin."),
                ));
            }
        },
    };

    let content = Value::String(content);
    let parsed = if scanner == "trivy" {
        read_trivy_report(&content)?
    } else {
        read_grype_report(&content)?
    };
    let as_of = context.values.as_of.clone();
    let options = MergeBridgeOptions {
        as_of: as_of.as_deref(),
    };
    let combined = merge_bridge_report(&parsed, &options);

    if context.format == OutputFormat::Json {
        context.out_json(&combined);
    } else {
        context.out(&format_bridge_markdown(&combined));
    }

    let Some(threshold) = context.values.fail_on.as_deref().filter(|t| !t.is_empty()) else {
        return Ok(0);
    };
    let mut worst = "ok";
    for item in list(&combined["lifecycle"]) {
        let status = text(&item["status"]);
        let finding = matches!(
            status,
            "removed" | "end-of-life" | "unsupported" | "deprecated" | "scheduled"
        );
        if finding && severity_level(status) > severity_level(worst) {
            worst = status;
        }
    }
    Ok(u8::from(should_fail(worst, threshold)))
}
