//! `ebb-tools import`: prints draft rules. Importers never write the registry.

use super::run::{Options, execute};
use super::summary::{measure_http_run, summarize, write_summary};
use crate::http::{Network, Transport};
use crate::{Error, Result, output, recording};
use std::collections::HashMap;
use std::path::{Path, PathBuf};

const VALUES: [&str; 10] = [
    "--gate-website",
    "--terraform-snapshots",
    "--out",
    "--now",
    "--record",
    "--replay",
    "--source-hash",
    "--summary",
    "--http-receipts",
    "--http-metrics",
];

pub fn run(arguments: &[String]) -> Result<()> {
    let mut values: HashMap<&str, &str> = HashMap::new();
    let mut list = false;
    let mut id = None;
    let mut arguments = arguments.iter();
    while let Some(argument) = arguments.next() {
        if argument == "--list" {
            list = true;
        } else if VALUES.contains(&argument.as_str()) {
            let value = arguments
                .next()
                .ok_or_else(|| Error(format!("{argument} needs a value.")))?;
            values.insert(argument, value);
        } else if !argument.starts_with("--") && id.is_none() {
            id = Some(argument.as_str());
        } else {
            // A selection flag is added with the importer that reads it; never ignore one.
            return Err(Error(format!("Unexpected argument \"{argument}\".")));
        }
    }

    let importers = super::all();
    if list {
        for importer in &importers {
            println!(
                "{}\t{}\t{}",
                importer.id(),
                importer.ecosystem(),
                importer.description()
            );
        }
        return Ok(());
    }
    let Some(id) = id else {
        return Err(Error::new(
            "Usage: ebb-tools import <importer-id> [--out FILE] [--now DATE] [--record FILE | --replay FILE], or --list",
        ));
    };
    let Some(importer) = importers.iter().find(|importer| importer.id() == id) else {
        let known: Vec<&str> = importers.iter().map(|i| i.id()).collect();
        return Err(Error(format!(
            "Unknown importer \"{id}\". Known: {}.",
            known.join(", ")
        )));
    };

    let path = |name: &str| values.get(name).map(|value| PathBuf::from(*value));
    let selected = super::e10d::selected(
        id,
        path("--terraform-snapshots").as_deref(),
        path("--gate-website").as_deref(),
        values.contains_key("--record") || values.contains_key("--replay"),
    )?;
    let importer = selected.as_ref().unwrap_or(importer);
    let options = Options {
        record: path("--record"),
        replay: path("--replay"),
        source_hash: path("--source-hash"),
        now: values.get("--now").map(|value| (*value).to_owned()),
        ..Options::default()
    };
    let mut transport = Transport::new(Network);
    transport.cap = importer.request_cap();
    let result = measure_http_run(
        values.get("--http-metrics").map(Path::new),
        id,
        None,
        || transport.requests(),
        || execute(importer.as_ref(), &transport, &options),
    );
    // Receipts are worth most when the run fails.
    if let Some(file) = path("--http-receipts") {
        let mut lines = String::new();
        for mut receipt in transport.receipts() {
            receipt.url = recording::redact(&receipt.url);
            lines += &(serde_json::to_string(&receipt)? + "\n");
        }
        output::write_file(&file, lines)?;
    }
    let (drafts, requests, bytes) = result?;
    let text = output::json_text(&drafts)?;
    match path("--out") {
        Some(file) => output::write_file(&file, text)?,
        None => print!("{text}"),
    }
    // Tables have no draft rules, so nothing to summarize.
    if let Some(file) = path("--summary")
        && drafts.get("rules").is_some()
    {
        write_summary(&file, &summarize(&drafts, requests, bytes))?;
    }
    Ok(())
}
