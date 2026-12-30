//! Ported from `src/conformance/cli.ts`.

use serde_json::{Value, json};

use super::consumer::{ConsumerOptions, run_consumer};
use super::producer::check_producer;
use crate::cli::context::CliIo;
use crate::cli::errors::{CliErrorOptions, wants_json, write_cli_error};
use crate::errors::{EbbError, EbbErrorCode};
use crate::upcoming::today;
use crate::validate::cli::parse_args;
use crate::validate::js;

const USAGE: &str = "Usage:
  ebb conformance producer <file>
  ebb conformance consumer [--report <file>] [--schemes <list>] [--profiles <list>] [--vectors <file>] -- <command> [args...]
";

macro_rules! vectors {
    ($($name:literal),+) => {
        [$(($name, include_str!(concat!("../../embedded/conformance/vectors/", $name, ".json")))),+]
    };
}

const VECTORS: [(&str, &str); 8] = vectors![
    "matching",
    "events",
    "predictions",
    "aliases",
    "vers-edges",
    "dates",
    "replacements",
    "distribution"
];

fn parse_file(path: &str) -> Result<Value, EbbError> {
    let bytes = std::fs::read(path).map_err(|error| {
        let text = if error.kind() == std::io::ErrorKind::NotFound {
            format!("ENOENT: no such file or directory, open '{path}'")
        } else {
            error.to_string()
        };
        EbbError::plain(EbbErrorCode::PackageFileNotFound, text)
    })?;
    js::parse(&String::from_utf8_lossy(&bytes))
        .map_err(|error| EbbError::plain(EbbErrorCode::Internal, error.message))
}

fn tags(value: Option<&str>) -> Option<Vec<String>> {
    let list = value?.split(',').filter(|tag| !tag.is_empty());
    Some(list.map(str::to_owned).collect())
}

fn valid_vector(entry: &Value) -> bool {
    entry["id"].is_string()
        && entry.get("expected").is_some()
        && ["schemes", "profiles"].iter().all(|key| {
            entry.get(key).is_none_or(|tags| {
                tags.as_array()
                    .is_some_and(|tags| tags.iter().all(Value::is_string))
            })
        })
}

fn run(args: &[String], io: &mut CliIo<'_>) -> Result<u8, EbbError> {
    let mode = args.first().map(String::as_str);
    if mode == Some("producer") && args.len() == 2 && !args[1].is_empty() {
        let issues = check_producer(&parse_file(&args[1])?, &today())?;
        if issues.is_empty() {
            let _ = io.stdout.write_all(b"Producer document passed.\n");
            return Ok(0);
        }
        let _ = writeln!(io.stderr, "{}", issues.join("\n"));
        return Ok(1);
    }
    let end = args.iter().position(|arg| arg == "--");
    let command = &args[end.map_or(0, |end| end + 1)..];
    let program = command.first().filter(|program| !program.is_empty());
    let (Some(end @ 1..), Some(_), Some("consumer")) = (end, program, mode) else {
        let name = command.first().map_or("undefined", String::as_str);
        let error = EbbError::new(
            EbbErrorCode::Internal,
            format!("Unknown conformance command \"{name}\"."),
        );
        let options = CliErrorOptions {
            exit: Some(2),
            remedy: Some(USAGE.trim_end()),
            ..CliErrorOptions::default()
        };
        return Ok(write_cli_error(io.stderr, &error, options));
    };
    let options = ["report", "schemes", "profiles", "vectors"];
    let found = parse_args(&args[1..end], &options, false, false)?;
    let report = found.get("report").unwrap_or("conformance-report.json");
    let profiles = tags(found.get("profiles"));
    let signed = profiles
        .as_ref()
        .is_some_and(|list| list.iter().any(|item| item == "signed-distribution"));
    let alone = profiles.as_ref().is_some_and(|list| list.len() == 1);
    let loaded: Vec<(String, Value)> = match found.get("vectors").filter(|path| !path.is_empty()) {
        Some(path) => vec![(path.to_owned(), parse_file(path)?)],
        None => VECTORS
            .iter()
            .filter(|(name, _)| {
                if *name == "distribution" {
                    signed
                } else {
                    !(signed && alone)
                }
            })
            .map(|(name, text)| {
                let value = js::parse(text).expect("the vectors of this package are JSON");
                ((*name).to_owned(), value)
            })
            .collect(),
    };
    let mut vectors = Vec::new();
    for (path, entries) in loaded {
        let Some(entries) = entries
            .as_array()
            .filter(|list| !list.is_empty() && list.iter().all(valid_vector))
        else {
            return Err(EbbError::new(
                EbbErrorCode::DataUnavailable,
                format!("{path}: expected a nonempty array of conformance vectors"),
            ));
        };
        vectors.extend(entries.iter().cloned());
    }
    let options = ConsumerOptions {
        timeout_ms: None,
        schemes: tags(found.get("schemes")),
        profiles,
    };
    let results = run_consumer(command, &vectors, &options)?;
    let count = |status: &str| results.iter().filter(|r| r.status == status).count();
    let (pass, fail) = (count("pass"), count("fail"));
    let skipped = results.len() - pass - fail;
    let body = json!({ "pass": pass, "fail": fail, "skipped": skipped, "results": results });
    std::fs::write(report, js::stringify(&body, 2) + "\n")?;
    let _ = writeln!(
        io.stdout,
        "{pass} passed, {fail} failed, {skipped} skipped. Report: {report}"
    );
    Ok(u8::from(fail > 0))
}

/// `ebb conformance`. Returns the exit code.
pub fn run_conformance(args: &[String], io: &mut CliIo<'_>) -> u8 {
    if matches!(args.first().map(String::as_str), Some("--help" | "-h")) {
        let _ = io.stdout.write_all(USAGE.as_bytes());
        return 0;
    }
    run(args, io).unwrap_or_else(|error| {
        let options = CliErrorOptions {
            json: wants_json(args),
            exit: Some(2),
            remedy: Some(USAGE.trim_end()),
            ..CliErrorOptions::default()
        };
        write_cli_error(io.stderr, &error, options)
    })
}
