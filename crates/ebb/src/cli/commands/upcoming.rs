//! Ported from `src/cli/commands/upcoming.ts`.

use std::io::{IsTerminal, Write};

use serde_json::Value;

use crate::cli::context::{CommandContext, OutputFormat};
use crate::cli::format::markdown::format_upcoming_markdown;
use crate::cli::format::openmetrics::format_upcoming_open_metrics;
use crate::cli::format::text::format_upcoming_text;
use crate::cli::format::{list, show, text};
use crate::countdown::{
    CountdownIo, CountdownOptions, build_countdown_rows_from_upcoming, render_countdown_json,
    run_countdown_with,
};
use crate::errors::EbbError;
use crate::export::ical::{ToICalOptions, to_ical};
use crate::registry::day_number;
use crate::upcoming::{UpcomingOptions, parse_within_window, upcoming};

/// The countdown writes where the command writes. Ctrl-C is left to the default handler.
struct Output<'a>(&'a mut dyn Write);

impl CountdownIo for Output<'_> {
    fn is_tty(&self) -> bool {
        std::io::stdout().is_terminal()
    }

    fn write(&mut self, text: &str) {
        let _ = self.0.write_all(text.as_bytes());
        let _ = self.0.flush();
    }

    fn wait(&mut self, milliseconds: u64) -> bool {
        std::thread::sleep(std::time::Duration::from_millis(milliseconds));
        true
    }
}

pub fn run_upcoming(context: &mut CommandContext<'_>) -> Result<u8, EbbError> {
    let within = context.values.within.clone().map(Value::from);
    let ecosystem = context.values.ecosystem.clone().filter(|e| !e.is_empty());
    let ecosystem = ecosystem.map(|name| [name]);
    let ecosystem = ecosystem.as_ref().map(<[String; 1]>::as_slice);
    let purl = context
        .values
        .purl
        .clone()
        .or_else(|| context.positional(1));
    let purls = purl.filter(|p| !p.is_empty()).map(|purl| [purl]);
    let purls = purls.as_ref().map(<[String; 1]>::as_slice);
    let as_of = context.values.as_of.clone();

    if context.format == OutputFormat::Ical {
        let calendar = to_ical(&ToICalOptions {
            within: within.as_ref(),
            ecosystem,
            purl: purls,
            as_of: as_of.as_deref(),
            ..ToICalOptions::default()
        })?;
        context.out(&calendar);
        return Ok(0);
    }

    let result = upcoming(&UpcomingOptions {
        within: within.as_ref(),
        ecosystem,
        purls,
        as_of: as_of.as_deref(),
        rules: None,
    })?;
    let day = show(&result["asOf"]);

    if context.values.countdown {
        // `upcoming` has accepted the day.
        let now = day_number(&day).unwrap_or_default() as f64 * 86_400_000.0;
        if context.format == OutputFormat::Json {
            let rows = build_countdown_rows_from_upcoming(list(&result["items"]), now, None);
            let document = render_countdown_json(&rows, now)?;
            context.out(&(document + "\n"));
        } else {
            let options = CountdownOptions {
                forecast: None,
                upcoming: Some(list(&result["items"])),
                rows: None,
                now,
                as_of: &day,
                limit: None,
                once: false,
                no_animation: !std::io::stdout().is_terminal(),
                color: Some(context.enable_color),
            };
            run_countdown_with(&options, &mut Output(&mut *context.io.stdout));
        }
    } else {
        match context.format {
            OutputFormat::Json => context.out_json(&result),
            OutputFormat::Markdown => context.out(&format_upcoming_markdown(&result)),
            OutputFormat::Openmetrics => {
                let status = context.data_status(Some(&day))?;
                context.out(&format_upcoming_open_metrics(&result, &status));
            }
            _ => context.out(&format_upcoming_text(&result, context.colors)),
        }
    }

    let Some(fail_within) = context.values.fail_within.clone() else {
        return Ok(0);
    };
    let window = parse_within_window(Some(&Value::from(fail_within)), &day)?;
    let failing = list(&result["items"]).iter().any(|item| {
        let deadline = text(&item["deadline"]);
        deadline >= day.as_str() && deadline <= window.until.as_str()
    });
    Ok(u8::from(failing))
}
