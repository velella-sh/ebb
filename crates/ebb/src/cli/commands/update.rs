//! Ported from `src/cli/commands/update.ts`.

use serde_json::Map;

use crate::cli::context::{CommandContext, OutputFormat};
use crate::cli::errors::{CliErrorOptions, write_cli_error};
use crate::data_source::DataSourceOptions;
use crate::data_update::apply::rollback;
use crate::data_update::types::{DataUpdateOptions, DataUpdateResult};
use crate::data_update::update;
use crate::errors::{EbbError, EbbErrorCode};

fn summary(result: &DataUpdateResult, if_older_than: Option<&str>) -> String {
    let DataUpdateResult { from, to, .. } = result;
    if result.skipped == Some(true) {
        let window = if_older_than.unwrap_or("undefined");
        return format!("Skipped update check: cached data is newer than {window}.\n");
    }
    let checked = if_older_than.is_some_and(|window| !window.is_empty());
    match result.status {
        "up-to-date" => {
            let prefix = if checked { "Checked for updates: " } else { "" };
            format!(
                "{prefix}Data is already up to date ({}, {}).\n",
                to.version, to.source
            )
        }
        "update-available" => format!(
            "Data update available: {} → {}.\nRun \"ebb update\" to download and apply.\n",
            from.version, to.version
        ),
        "downloaded" => format!(
            "✓ Downloaded data version {} to cache (pinned).\n",
            to.version
        ),
        _ => {
            let delta = result.summary.map_or_else(String::new, |summary| {
                let sign = if summary.delta >= 0 { "+" } else { "" };
                format!(" ({sign}{} rules)", summary.delta)
            });
            let prefix = if checked {
                "✓ Checked and updated data successfully:"
            } else {
                "✓ Updated data successfully:"
            };
            format!(
                "{prefix}\n  Active: {} ({}){delta}\n  Previous: {} ({})\n  Digest: {}\n  Signer: {}\n",
                to.version,
                to.source,
                from.version,
                from.source,
                result.content_digest.as_deref().unwrap_or("n/a"),
                result.signer.as_ref().map_or("n/a", |s| &s.identity)
            )
        }
    }
}

fn run(context: &mut CommandContext<'_>) -> Result<(), EbbError> {
    let json = context.format == OutputFormat::Json;
    if context.values.rollback {
        let result = rollback(&DataSourceOptions::default(), None)?;
        if json {
            context.out_json(&result);
        } else {
            context.out(&format!(
                "✓ Rolled back data successfully:\n  Active: {} ({})\n  Previous: {} ({})\n",
                result.to.version, result.to.source, result.from.version, result.from.source
            ));
        }
        return Ok(());
    }

    let values = &context.values;
    let present = |value: &Option<String>| value.clone().filter(|text| !text.is_empty());
    let version = values
        .data_version
        .clone()
        .or_else(|| context.positional(1));
    let options = DataUpdateOptions {
        check: values.check,
        allow_downgrade: values.allow_downgrade,
        channel: Some(
            values
                .channel
                .clone()
                .unwrap_or_else(|| "stable".to_owned()),
        ),
        from: values.from.clone(),
        signature: values.signature.clone(),
        offline: values.offline,
        if_older_than: values.if_older_than.clone(),
        delta: present(&values.delta),
        base: present(&values.base),
        version: version.filter(|v| !v.is_empty()),
        ..DataUpdateOptions::default()
    };
    let result = update(&options)?;
    if json {
        context.out_json(&result);
    } else {
        context.out(&summary(&result, options.if_older_than.as_deref()));
    }
    Ok(())
}

pub fn run_update(context: &mut CommandContext<'_>) -> Result<u8, EbbError> {
    let Err(error) = run(context) else {
        return Ok(0);
    };
    let legacy = context.json && error.code != EbbErrorCode::Offline;
    let options = CliErrorOptions {
        json: context.json,
        exit: Some(1),
        legacy_fields: legacy.then(Map::new),
        ..CliErrorOptions::default()
    };
    let stream = if legacy {
        &mut context.io.stdout
    } else {
        &mut context.io.stderr
    };
    Ok(write_cli_error(*stream, &error, options))
}
