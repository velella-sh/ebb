//! Ported from `src/cli/commands/decision-diff.ts`.

use serde_json::Value;

use crate::cli::context::{CommandContext, OutputFormat};
use crate::cli::errors::CliErrorOptions;
use crate::cli::input::extract_purl_and_version;
use crate::decision_diff::{DecisionDiffOptions, decision_diff, format_decision_diff_text};
use crate::errors::{EbbError, EbbErrorCode};

pub fn run_decision_diff(context: &mut CommandContext<'_>) -> Result<u8, EbbError> {
    let present = |value: &Option<String>| value.clone().filter(|text| !text.is_empty());
    let values = &context.values;
    let (Some(purl_arg), Some(from), Some(to), Some(from_data), Some(to_data)) = (
        context.positional(1),
        present(&values.from),
        present(&values.to),
        present(&values.from_data),
        present(&values.to_data),
    ) else {
        return Ok(context.input_error(
            EbbErrorCode::Internal,
            "Missing arguments.",
            Some("Usage: ebb decision-diff <purl> [version] --from <date> --to <date> --from-data <snapshot> --to-data <snapshot>"),
        ));
    };

    let (purl, version) = extract_purl_and_version(&purl_arg, context.positional(2).as_deref());
    let (from_data, to_data) = (Value::from(from_data), Value::from(to_data));
    let result = decision_diff(&DecisionDiffOptions {
        purl: &purl,
        version: version.as_deref().filter(|v| !v.is_empty()),
        context: None,
        cache_directory: None,
        from: &from,
        to: &to,
        from_snapshot: &from_data,
        to_snapshot: &to_data,
    });
    match result {
        Ok(result) => {
            if context.format == OutputFormat::Json {
                context.out_json(&result);
            } else {
                context.out(&(format_decision_diff_text(&result) + "\n"));
            }
            Ok(0)
        }
        Err(error) => Ok(context.report(
            &error,
            CliErrorOptions {
                json: context.json,
                exit: Some(2),
                context: Some("Decision diff failed"),
                ..CliErrorOptions::default()
            },
        )),
    }
}
