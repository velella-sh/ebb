//! Ported from `src/validate/cli.ts`.

use std::path::Path;

use super::discover::{
    Diagnostic, KeyOrder, ReadError, discover, locate, read_source, relative, resolve,
};
use super::issues::Issue;
use super::report::{Format, validation_report};
use crate::cli::context::CliIo;
use crate::cli::errors::{CliErrorOptions, wants_json, write_cli_error};
use crate::conformance::producer::producer_issues;
use crate::errors::{EbbError, EbbErrorCode};
use crate::upcoming::today;

const USAGE: &str =
    "Usage: ebb validate [path] [--kind declaration|document] [--format text|json|github]\n";
const DOCUMENT_SCHEMA: &str = "https://velella.sh/ebb/schemas/lifecycle/document.schema.json";

/// Node's `parseArgs`, for string options and one boolean `--help`.
// shortcut: covers the options of `validate` and `conformance`; E6 ports the full parser.
pub(crate) struct Args {
    pub values: Vec<(String, String)>,
    pub positionals: Vec<String>,
    pub help: bool,
}

impl Args {
    pub fn get(&self, name: &str) -> Option<&str> {
        self.values
            .iter()
            .rev()
            .find(|(key, _)| key == name)
            .map(|(_, value)| value.as_str())
    }
}

pub(crate) fn parse_args(
    args: &[String],
    options: &[&str],
    help: bool,
    positionals: bool,
) -> Result<Args, EbbError> {
    let fail = |message: String| Err(EbbError::plain(EbbErrorCode::Internal, message));
    let mut found = Args {
        values: Vec::new(),
        positionals: Vec::new(),
        help: false,
    };
    let mut rest = args.iter();
    while let Some(arg) = rest.next() {
        if arg == "--" {
            found.positionals.extend(rest.by_ref().cloned());
            break;
        }
        if arg.len() < 2 || !arg.starts_with('-') {
            found.positionals.push(arg.clone());
            continue;
        }
        if help && (arg == "-h" || arg == "--help") {
            found.help = true;
            continue;
        }
        let (name, inline) = match arg.split_once('=') {
            Some((name, value)) if arg.starts_with("--") => (name, Some(value.to_owned())),
            _ => (arg.as_str(), None),
        };
        let Some(key) = name.strip_prefix("--").filter(|key| options.contains(key)) else {
            let shown = if arg.starts_with("--") {
                name.to_owned()
            } else {
                arg.chars().take(2).collect()
            };
            let hint = if positionals {
                format!(
                    ". To specify a positional argument starting with a '-', place it at the end of the command after '--', as in '-- \"{shown}\""
                )
            } else {
                String::new()
            };
            return fail(format!("Unknown option '{shown}'{hint}"));
        };
        let value = match inline {
            Some(value) => value,
            None => match rest.next() {
                Some(value) if value.len() > 1 && value.starts_with('-') => {
                    return fail(format!(
                        "Option '--{key}' argument is ambiguous.\nDid you forget to specify the option argument for '--{key}'?\nTo specify an option argument starting with a dash use '--{key}=-XYZ'."
                    ));
                }
                Some(value) => value.clone(),
                None => return fail(format!("Option '--{key} <value>' argument missing")),
            },
        };
        found.values.push((key.to_owned(), value));
    }
    if !positionals && let Some(first) = found.positionals.first() {
        return fail(format!(
            "Unexpected argument '{first}'. This command does not take positional arguments"
        ));
    }
    Ok(found)
}

fn internal(message: &str) -> EbbError {
    EbbError::new(EbbErrorCode::Internal, message)
}

fn run(args: &[String], io: &mut CliIo<'_>) -> Result<u8, EbbError> {
    let cwd = std::env::current_dir()?;
    let found = parse_args(args, &["kind", "format"], true, true)?;
    if found.help {
        let _ = io.stdout.write_all(USAGE.as_bytes());
        return Ok(0);
    }
    let kind = found.get("kind");
    if found.positionals.len() > 1 {
        return Err(internal("provide at most one path"));
    }
    if !matches!(kind, None | Some("declaration" | "document")) {
        return Err(internal("--kind must be declaration or document"));
    }
    let format = match found.get("format").unwrap_or("text") {
        "text" => Format::Text,
        "json" => Format::Json,
        "github" => Format::Github,
        _ => return Err(internal("--format must be text, json, or github")),
    };
    let target = found.positionals.first().map_or(".", String::as_str);
    let path = resolve(&cwd, Path::new(target));
    let info = std::fs::metadata(&path).map_err(|error| {
        let text = if error.kind() == std::io::ErrorKind::NotFound {
            let path = path.display();
            format!("ENOENT: no such file or directory, stat '{path}'")
        } else {
            error.to_string()
        };
        EbbError::plain(EbbErrorCode::PackageFileNotFound, text)
    })?;
    let directory = info.is_dir();
    if !info.is_file() && !directory {
        return Err(internal("expected a regular file or project directory"));
    }
    if kind == Some("document") && directory {
        return Err(internal("--kind document requires a JSON file"));
    }

    // Manifests have their own rules, while a generic JSON file can carry either document type.
    let name = path.file_name().and_then(|name| name.to_str());
    let generic = !directory
        && !matches!(
            name,
            Some("package.json" | "pyproject.toml" | "lifecycle.json")
        );
    let file = relative(&cwd, &path);
    let checked = (|| -> Result<(String, Vec<Diagnostic>), ReadError> {
        let source = if kind == Some("document") || kind.is_none() && generic {
            read_source(&path, &cwd, false)?
        } else {
            None
        };
        let document = source.as_ref().filter(|source| {
            let json = &source.input;
            kind == Some("document")
                || json.get("schemaVersion").is_some()
                || json.get("rules").is_some()
                || json["$schema"] == DOCUMENT_SCHEMA
        });
        let Some(source) = document else {
            return discover(&path, directory, &cwd, source.as_ref()).map_err(ReadError::Other);
        };
        let diagnostics = producer_issues(&source.input, &today())
            .map_err(ReadError::Other)?
            .into_iter()
            .map(|found| {
                let order = if found.message_first {
                    KeyOrder::MessageFirst
                } else {
                    KeyOrder::Issue
                };
                let issue = Issue {
                    id: found.id,
                    pointer: found.pointer,
                    message: found.message,
                };
                Diagnostic {
                    order,
                    ..locate(source, issue, "")
                }
            })
            .collect();
        Ok((file.clone(), diagnostics))
    })();
    let (file, diagnostics) = match checked {
        Ok(found) => found,
        Err(ReadError::Source(error)) => {
            let id = if kind == Some("document") || generic {
                "ELF-DIST-01"
            } else {
                "ELF-DECLARATION-04"
            };
            let found = Diagnostic {
                id: id.to_owned(),
                pointer: String::new(),
                file: error.file,
                line: error.line,
                message: error.message,
                order: KeyOrder::MessageLast,
            };
            (file, vec![found])
        }
        Err(ReadError::Other(error)) => return Err(error),
    };
    let report = validation_report(format, &file, &diagnostics);
    let stream = if !diagnostics.is_empty() && format == Format::Text {
        &mut io.stderr
    } else {
        &mut io.stdout
    };
    let _ = stream.write_all(report.as_bytes());
    Ok(u8::from(!diagnostics.is_empty()))
}

/// `ebb validate`. Returns the exit code.
pub fn run_validate(args: &[String], io: &mut CliIo<'_>) -> u8 {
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
