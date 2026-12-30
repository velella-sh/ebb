//! Ported from `src/cli/commands/forecast.ts`.

use crate::cli::context::{CommandContext, OutputFormat};
use crate::cli::format::markdown::format_forecast_markdown;
use crate::cli::format::text::format_forecast_text;
use crate::cli::parse_int;
use crate::data::load::{BUNDLED_ECOSYSTEMS, load_ecosystem};
use crate::errors::{EbbError, EbbErrorCode};
use crate::forecast::{DEFAULT_FORECAST_MONTHS, build_forecast};
use crate::types::domain::LifecycleScan;
use crate::upcoming::today;

pub fn run_forecast(context: &mut CommandContext<'_>) -> Result<u8, EbbError> {
    let as_of = context.values.as_of.clone().unwrap_or_else(today);
    let mut months = DEFAULT_FORECAST_MONTHS;
    if let Some(given) = context.values.months.as_deref().filter(|m| !m.is_empty()) {
        let Some(given) = parse_int(given).filter(|m| *m >= 1.0) else {
            let remedy = if context.json {
                "Supply a positive integer."
            } else {
                "Supply a positive integer, for example \"ebb forecast --months 6\"."
            };
            let message = "Invalid months argument.";
            return Ok(context.input_error(EbbErrorCode::Internal, message, Some(remedy)));
        };
        months = given;
    }
    let wanted = context
        .values
        .ecosystem
        .as_deref()
        .filter(|e| !e.is_empty());
    let wanted = wanted.map(str::to_lowercase);

    let mut rules = Vec::new();
    for name in BUNDLED_ECOSYSTEMS {
        if wanted.as_deref().is_none_or(|wanted| wanted == name) {
            rules.extend(load_ecosystem(name)?.rules.iter().cloned());
        }
    }

    let scan = LifecycleScan {
        root: ".".to_owned(),
        findings: Vec::new(),
    };
    let forecast = build_forecast(&scan, &rules, &as_of, Some(months))?;

    match context.format {
        OutputFormat::Json => context.out_json(&forecast),
        OutputFormat::Markdown => context.out(&format_forecast_markdown(&forecast)),
        _ => context.out(&format_forecast_text(&forecast, context.colors)),
    }
    Ok(0)
}
