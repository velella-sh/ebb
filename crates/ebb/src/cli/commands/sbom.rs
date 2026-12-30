//! Ported from `src/cli/commands/sbom.ts`.

use std::path::Path;

use chrono::Utc;

use crate::cli::context::CliIo;
use crate::cli::errors::{CliErrorOptions, write_cli_error};
use crate::cli::{OptionSpec, flag, parse_args, read_file, short, value};
use crate::data_update::cache::write_atomically;
use crate::errors::{EbbError, EbbErrorCode};
use crate::sbom::index::{EnrichSbomOptions, SbomFormat, enrich_sbom};
use crate::validate::discover::resolve;
use crate::validate::js;

const USAGE: &str =
    "Usage: ebb sbom enrich <file> [--out <file>] [--format cyclonedx|spdx] [--predictions]";

/// `sbomOptions`
const OPTIONS: [OptionSpec; 4] = [
    value("out"),
    value("format"),
    flag("predictions"),
    short("help", 'h'),
];

fn internal(message: &str) -> EbbError {
    EbbError::new(EbbErrorCode::Internal, message)
}

fn run(args: &[String], io: &mut CliIo<'_>) -> Result<(), EbbError> {
    let parsed = parse_args(args, &OPTIONS)?;
    if parsed.flag("help") {
        let _ = writeln!(io.stdout, "{USAGE}");
        return Ok(());
    }
    let [command, file] = parsed.positionals.as_slice() else {
        return Err(internal(USAGE));
    };
    if command != "enrich" || file.is_empty() {
        return Err(internal(USAGE));
    }
    let format = match parsed.get("format").as_deref() {
        None => None,
        Some("cyclonedx") => Some(SbomFormat::Cyclonedx),
        Some("spdx") => Some(SbomFormat::Spdx),
        Some(_) => return Err(internal("--format must be cyclonedx or spdx.")),
    };
    let out = parsed.get("out");
    let cwd = std::env::current_dir()?;
    let same = |out: &String| resolve(&cwd, Path::new(out)) == resolve(&cwd, Path::new(file));
    if out.as_ref().is_some_and(same) {
        return Err(internal(
            "Choose an output path different from the input SBOM.",
        ));
    }
    let input = js::parse(&String::from_utf8_lossy(&read_file(file)?))
        .map_err(|error| EbbError::plain(EbbErrorCode::Internal, error.message))?;
    let options = EnrichSbomOptions {
        ebb: None,
        predictions: parsed.flag("predictions"),
    };
    let enriched = enrich_sbom(&input, format, Utc::now(), &options)?;
    let output = js::stringify(&enriched.document, 2) + "\n";
    let report = js::stringify(&enriched.summary.to_value(), 0) + "\n";
    if let Some(out) = out {
        write_atomically(Path::new(&out), &output)?;
        let _ = io.stdout.write_all(report.as_bytes());
    } else {
        let _ = io.stdout.write_all(output.as_bytes());
        let _ = io.stderr.write_all(report.as_bytes());
    }
    Ok(())
}

pub fn run_sbom(args: &[String], io: &mut CliIo<'_>) -> u8 {
    match run(args, io) {
        Ok(()) => 0,
        Err(error) => {
            let options = CliErrorOptions {
                exit: Some(2),
                remedy: Some(USAGE),
                ..CliErrorOptions::default()
            };
            write_cli_error(io.stderr, &error, options)
        }
    }
}
