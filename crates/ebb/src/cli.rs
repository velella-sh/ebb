//! Ported from `src/cli.ts`, with `src/cli/contract.ts` (the dispatch table) and `src/cli/stdin.ts`.
//!
//! `parseArgs` and the `fail` and `inputError` closures live here.

pub mod cache;
pub mod commands;
pub mod confidence;
pub mod context;
pub mod errors;
pub mod format;
pub mod help;
pub mod input;
pub mod line_states;
pub mod mcp_config;
pub mod release_log;
pub mod severity;

use std::io::{IsTerminal, Read, Write};
use std::time::{SystemTime, UNIX_EPOCH};

use crate::cli::context::{
    CliIo, CliValues, CommandContext, DEFAULT_FAIL_ON, DEFAULT_FORMAT, OutputFormat,
};
use crate::cli::errors::{CliErrorOptions, wants_json, write_cli_error};
use crate::cli::format::color::{create_colors, is_color_supported};
use crate::data_status::{DataStatus, DataStatusOptions, data_status};
use crate::errors::{EbbError, EbbErrorCode};
use crate::registry::parse_day;
use crate::version::VERSION;

type Command = fn(&mut CommandContext<'_>) -> Result<u8, EbbError>;

/// `commands` of `contract.ts`. `mcp` is dispatched before the output options are read.
fn find_command(name: &str) -> Option<Command> {
    use commands::*;
    if name.to_lowercase().starts_with("pkg:") || name.contains('/') {
        return Some(check::run_check);
    }
    Some(match name {
        "check" => check::run_check,
        "as-of" => as_of::run_as_of,
        "check-all" => check_all::run_check_all,
        "bridge" => bridge::run_bridge,
        "replacement" => replacement::run_replacement,
        "versions" => versions::run_versions,
        "rules" => rules::run_rules,
        "upcoming" => upcoming::run_upcoming,
        "forecast" => forecast::run_forecast,
        "recent" => recent::run_recent,
        "timeline" => timeline::run_timeline,
        "stale" => stale::run_stale,
        "sources" => sources::run_sources,
        "verify" => verify::run_verify,
        "update" => update::run_update,
        "diff" => diff::run_diff,
        "decision-diff" => decision_diff::run_decision_diff,
        "data-status" => data_status::run_data_status,
        "cache" => cache::run_cache,
        "release-log" => release_log::run_release_log,
        _ => return None,
    })
}

/// Commands whose answer depends on how fresh the data is.
const STALE_WARNED: [&str; 12] = [
    "check",
    "as-of",
    "check-all",
    "replacement",
    "versions",
    "rules",
    "upcoming",
    "forecast",
    "recent",
    "stale",
    "sources",
    "diff",
];

/// One option of a `parseArgs` table: its long name, its short letter, and whether it takes a value.
pub(crate) struct OptionSpec {
    name: &'static str,
    short: Option<char>,
    takes_value: bool,
}

const fn flag(name: &'static str) -> OptionSpec {
    OptionSpec {
        name,
        short: None,
        takes_value: false,
    }
}

const fn short(name: &'static str, letter: char) -> OptionSpec {
    OptionSpec {
        name,
        short: Some(letter),
        takes_value: false,
    }
}

const fn value(name: &'static str) -> OptionSpec {
    OptionSpec {
        name,
        short: None,
        takes_value: true,
    }
}

/// `commandOptions`
const COMMAND_OPTIONS: [OptionSpec; 40] = [
    flag("json"),
    value("format"),
    value("as-of"),
    flag("lts-only"),
    value("within"),
    value("fail-within"),
    value("months"),
    flag("countdown"),
    value("older-than"),
    value("max-age"),
    value("ecosystem"),
    value("purl"),
    value("event"),
    value("signature"),
    value("fail-on"),
    value("min-confidence"),
    value("lines"),
    flag("check"),
    flag("rollback"),
    value("if-older-than"),
    value("channel"),
    flag("allow-downgrade"),
    value("data-version"),
    value("since"),
    flag("fetch"),
    flag("color"),
    flag("no-color"),
    flag("no-hint"),
    flag("offline"),
    value("from"),
    value("to"),
    value("from-data"),
    value("to-data"),
    value("delta"),
    value("base"),
    short("quiet", 'q'),
    value("print-config"),
    flag("self-test"),
    short("help", 'h'),
    short("version", 'v'),
];

#[derive(Default)]
pub(crate) struct Parsed {
    /// In the order given; a flag has no value.
    values: Vec<(&'static str, Option<String>)>,
    pub positionals: Vec<String>,
}

impl Parsed {
    pub fn flag(&self, name: &str) -> bool {
        self.values.iter().any(|(key, _)| *key == name)
    }

    /// The last value wins.
    pub fn get(&self, name: &str) -> Option<String> {
        let found = self.values.iter().rev().find(|(key, _)| *key == name);
        found.and_then(|(_, value)| value.clone())
    }
}

fn parse_failure(message: String) -> EbbError {
    EbbError::plain(EbbErrorCode::Internal, message)
}

/// Node's strict `parseArgs` with positionals, including its error texts.
pub(crate) fn parse_args(args: &[String], options: &[OptionSpec]) -> Result<Parsed, EbbError> {
    let named = |option: &OptionSpec| match option.short {
        Some(letter) => format!("-{letter}, --{}", option.name),
        None => format!("--{}", option.name),
    };
    let unknown = |shown: &str| {
        parse_failure(format!(
            "Unknown option '{shown}'. To specify a positional argument starting with a '-', place it at the end of the command after '--', as in '-- \"{shown}\""
        ))
    };
    let mut parsed = Parsed::default();
    let mut rest = args.iter();
    while let Some(arg) = rest.next() {
        if arg == "--" {
            parsed.positionals.extend(rest.by_ref().cloned());
            break;
        }
        if arg.len() < 2 || !arg.starts_with('-') {
            parsed.positionals.push(arg.clone());
            continue;
        }
        let (option, inline) = if let Some(long) = arg.strip_prefix("--") {
            let (name, inline) = match long.split_once('=') {
                Some((name, value)) => (name, Some(value.to_owned())),
                None => (long, None),
            };
            let option = options.iter().find(|option| option.name == name);
            (option.ok_or_else(|| unknown(&format!("--{name}")))?, inline)
        } else {
            // A group of short flags. No short option here takes a value.
            for letter in arg.chars().skip(1) {
                let option = options.iter().find(|option| option.short == Some(letter));
                let option = option.ok_or_else(|| unknown(&format!("-{letter}")))?;
                parsed.values.push((option.name, None));
            }
            continue;
        };
        if !option.takes_value {
            if inline.is_some() {
                return Err(parse_failure(format!(
                    "Option '{}' does not take an argument",
                    named(option)
                )));
            }
            parsed.values.push((option.name, None));
            continue;
        }
        let value = match inline {
            Some(value) => value,
            None => match rest.next() {
                Some(value) if value.len() > 1 && value.starts_with('-') => {
                    let name = option.name;
                    return Err(parse_failure(format!(
                        "Option '--{name}' argument is ambiguous.\nDid you forget to specify the option argument for '--{name}'?\nTo specify an option argument starting with a dash use '--{name}=-XYZ'."
                    )));
                }
                Some(value) => value.clone(),
                None => {
                    return Err(parse_failure(format!(
                        "Option '{} <value>' argument missing",
                        named(option)
                    )));
                }
            },
        };
        parsed.values.push((option.name, Some(value)));
    }
    Ok(parsed)
}

fn cli_values(parsed: &Parsed) -> CliValues {
    let get = |name| parsed.get(name);
    let flag = |name| parsed.flag(name);
    CliValues {
        json: flag("json"),
        format: get("format"),
        as_of: get("as-of"),
        lts_only: flag("lts-only"),
        within: get("within"),
        fail_within: get("fail-within"),
        months: get("months"),
        countdown: flag("countdown"),
        older_than: get("older-than"),
        max_age: get("max-age"),
        ecosystem: get("ecosystem"),
        purl: get("purl"),
        event: get("event"),
        signature: get("signature"),
        fail_on: get("fail-on"),
        min_confidence: get("min-confidence"),
        lines: get("lines"),
        check: flag("check"),
        rollback: flag("rollback"),
        if_older_than: get("if-older-than"),
        channel: get("channel"),
        allow_downgrade: flag("allow-downgrade"),
        data_version: get("data-version"),
        since: get("since"),
        fetch: flag("fetch"),
        color: flag("color"),
        no_color: flag("no-color"),
        no_hint: flag("no-hint"),
        offline: flag("offline"),
        from: get("from"),
        to: get("to"),
        from_data: get("from-data"),
        to_data: get("to-data"),
        delta: get("delta"),
        base: get("base"),
        quiet: flag("quiet"),
        print_config: get("print-config"),
        self_test: flag("self-test"),
        help: flag("help"),
        version: flag("version"),
    }
}

impl CommandContext<'_> {
    /// Writes the error to standard error and returns the exit code.
    pub(crate) fn fail(&mut self, error: &EbbError, exit: u8, remedy: Option<&str>) -> u8 {
        let options = CliErrorOptions {
            json: self.json,
            exit: Some(exit),
            remedy,
            ..CliErrorOptions::default()
        };
        write_cli_error(self.io.stderr, error, options)
    }

    pub(crate) fn input_error(
        &mut self,
        code: EbbErrorCode,
        message: impl Into<String>,
        remedy: Option<&str>,
    ) -> u8 {
        let remedy = match remedy {
            Some(remedy) if !self.json && remedy.starts_with("Usage: ebb ") => {
                Some(format!("Use \"{}\".", &remedy["Usage: ".len()..]))
            }
            None if !self.json && code == EbbErrorCode::InvalidVersion => Some(
                "Include the version in the PURL (pkg:npm/request@2.88.2) or pass it separately (pkg:npm/request 2.88.2)."
                    .to_owned(),
            ),
            remedy => remedy.map(str::to_owned),
        };
        self.fail(&EbbError::new(code, message), 2, remedy.as_deref())
    }

    /// An error that `--json` sends to standard output.
    pub(crate) fn report(&mut self, error: &EbbError, options: CliErrorOptions) -> u8 {
        let stream = if self.json {
            &mut self.io.stdout
        } else {
            &mut self.io.stderr
        };
        write_cli_error(*stream, error, options)
    }

    pub(crate) fn out(&mut self, text: &str) {
        let _ = self.io.stdout.write_all(text.as_bytes());
    }

    /// `JSON.stringify(value, null, 2)` and a newline.
    pub(crate) fn out_json(&mut self, value: &impl serde::Serialize) {
        let value = serde_json::to_value(value).expect("results serialize");
        self.out(&(crate::validate::js::stringify(&value, 2) + "\n"));
    }

    pub(crate) fn positional(&self, index: usize) -> Option<String> {
        self.positionals
            .get(index)
            .filter(|text| !text.is_empty())
            .cloned()
    }

    /// `dataStatus({ now, maxAgeDays })` with the `--max-age` flag.
    pub(crate) fn data_status(&self, now: Option<&str>) -> Result<DataStatus, EbbError> {
        // `Number.parseInt`; a value that is not a number leaves the configured threshold.
        let max_age_days = self.values.max_age.as_deref().and_then(parse_int);
        data_status(&DataStatusOptions {
            now: now.and_then(instant),
            max_age_days,
            cache_directory: None,
        })
    }
}

/// `Number.parseInt(text, 10)`, `None` for `NaN`.
pub(crate) fn parse_int(text: &str) -> Option<f64> {
    let text = crate::purl::js_trim(text);
    let (sign, digits) = match text.strip_prefix('-') {
        Some(rest) => (-1.0, rest),
        None => (1.0, text.strip_prefix('+').unwrap_or(text)),
    };
    let end = digits.find(|c: char| !c.is_ascii_digit());
    let number: f64 = digits[..end.unwrap_or(digits.len())].parse().ok()?;
    Some(sign * number)
}

// shortcut: a day or an RFC 3339 time. Another spelling `Date` reads counts as the present.
fn instant(text: &str) -> Option<SystemTime> {
    let milliseconds = match parse_day(text) {
        Some(day) => day.and_hms_opt(0, 0, 0)?.and_utc().timestamp_millis(),
        None => chrono::DateTime::parse_from_rfc3339(text)
            .ok()?
            .timestamp_millis(),
    };
    let offset = std::time::Duration::from_millis(milliseconds.unsigned_abs());
    if milliseconds < 0 {
        UNIX_EPOCH.checked_sub(offset)
    } else {
        UNIX_EPOCH.checked_add(offset)
    }
}

/// `readStream`
pub(crate) fn read_stream(stream: &mut dyn Read) -> Result<String, EbbError> {
    let mut bytes = Vec::new();
    stream.read_to_end(&mut bytes)?;
    Ok(String::from_utf8_lossy(&bytes).into_owned())
}

/// A file error worded as Node words it.
pub(crate) fn node_fs_error(error: &std::io::Error, path: &str) -> EbbError {
    use std::io::ErrorKind;
    let message = match error.kind() {
        ErrorKind::NotFound => format!("ENOENT: no such file or directory, open '{path}'"),
        ErrorKind::PermissionDenied => format!("EACCES: permission denied, open '{path}'"),
        ErrorKind::IsADirectory => "EISDIR: illegal operation on a directory, read".to_owned(),
        _ => error.to_string(),
    };
    let code = if error.kind() == ErrorKind::NotFound {
        EbbErrorCode::PackageFileNotFound
    } else {
        EbbErrorCode::Internal
    };
    EbbError::plain(code, message)
}

pub(crate) fn read_file(path: &str) -> Result<Vec<u8>, EbbError> {
    std::fs::read(path).map_err(|error| node_fs_error(&error, path))
}

pub(crate) fn stdin_is_terminal() -> bool {
    std::io::stdin().is_terminal()
}

pub fn run_cli(args: &[String], io: &mut CliIo<'_>) -> u8 {
    match args.first().map(String::as_str) {
        Some("validate") => return crate::validate::cli::run_validate(&args[1..], io),
        Some("conformance") => return crate::conformance::cli::run_conformance(&args[1..], io),
        Some("sbom") => return commands::sbom::run_sbom(&args[1..], io),
        _ => {}
    }

    let json = wants_json(args);
    let parsed = match parse_args(args, &COMMAND_OPTIONS) {
        Ok(parsed) => parsed,
        Err(error) => {
            let options = CliErrorOptions {
                json,
                exit: Some(2),
                remedy: Some("Run \"ebb --help\" to see supported arguments."),
                ..CliErrorOptions::default()
            };
            return write_cli_error(io.stderr, &error, options);
        }
    };
    let values = cli_values(&parsed);
    let positionals = parsed.positionals;

    if values.version {
        let _ = writeln!(io.stdout, "ebb {VERSION}");
        return 0;
    }
    let first = positionals.first().cloned().unwrap_or_default();
    if values.help || positionals.is_empty() || first == "help" {
        let _ = io.stdout.write_all(help::HELP_TEXT.as_bytes());
        return 0;
    }
    if first == "version" {
        let _ = writeln!(io.stdout, "ebb {VERSION}");
        return 0;
    }

    let fail_on = values.fail_on.clone();
    let min_confidence = values.min_confidence.clone();
    let format = values.format.clone();
    let mut context = CommandContext {
        first: first.clone(),
        positionals,
        io: CliIo {
            stdout: &mut *io.stdout,
            stderr: &mut *io.stderr,
            stdin: match &mut io.stdin {
                Some(stream) => Some(&mut **stream),
                None => None,
            },
        },
        json,
        format: DEFAULT_FORMAT,
        enable_color: false,
        colors: create_colors(false),
        no_hint: values.no_hint,
        fail_on: fail_on.unwrap_or_else(|| DEFAULT_FAIL_ON.to_owned()),
        min_confidence,
        values,
    };

    if first == "mcp" {
        return commands::mcp::run_mcp(&mut context)
            .unwrap_or_else(|error| context.fail(&error, 2, None));
    }

    if context.values.json {
        context.format = OutputFormat::Json;
    } else if let Some(given) = format.filter(|given| !given.is_empty()) {
        context.format = match given.to_lowercase().as_str() {
            "json" => OutputFormat::Json,
            "markdown" => OutputFormat::Markdown,
            "text" => OutputFormat::Text,
            "ical" => OutputFormat::Ical,
            "openmetrics" => OutputFormat::Openmetrics,
            _ => {
                return context.input_error(
                    EbbErrorCode::Internal,
                    format!("Invalid format \"{given}\"."),
                    Some("Select text, markdown, json, ical, or openmetrics."),
                );
            }
        };
    }

    context.enable_color = is_color_supported(context.values.color, context.values.no_color);
    context.colors = create_colors(context.enable_color);
    if let Some(level) = &context.min_confidence
        && !["tentative", "likely", "confirmed"].contains(&level.to_lowercase().as_str())
    {
        let message = format!("Invalid min-confidence \"{level}\".");
        return context.input_error(
            EbbErrorCode::Internal,
            message,
            Some("Select tentative, likely, or confirmed."),
        );
    }

    let warned = STALE_WARNED.contains(&first.as_str())
        || first.to_lowercase().starts_with("pkg:")
        || first.contains('/');
    // A failure to read the data is reported by the command itself.
    if warned
        && !context.values.quiet
        && let Ok(status) = data_status(&DataStatusOptions::default())
        && status.stale
    {
        let _ = writeln!(
            context.io.stderr,
            "Warning: Data is {} days old (exceeds {}d freshness threshold). Run 'ebb update' to refresh.",
            status.age_days, status.stale_after_days
        );
    }

    let Some(command) = find_command(&first) else {
        return context.input_error(
            EbbErrorCode::Internal,
            format!("Unknown command \"{first}\"."),
            Some("Run \"ebb --help\" for usage."),
        );
    };
    command(&mut context).unwrap_or_else(|error| context.fail(&error, 2, None))
}

/// Runs the CLI on the process streams and returns the exit code.
pub fn start_cli(args: &[String]) -> u8 {
    let mut stdout = std::io::stdout().lock();
    let mut stderr = std::io::stderr();
    let mut stdin = std::io::stdin();
    let mut io = CliIo {
        stdout: &mut stdout,
        stderr: &mut stderr,
        stdin: Some(&mut stdin),
    };
    let code = run_cli(args, &mut io);
    let _ = stdout.flush();
    code
}

#[cfg(test)]
mod tests {
    use super::*;

    fn failure(args: &[&str]) -> String {
        let args: Vec<String> = args.iter().map(|arg| (*arg).to_owned()).collect();
        parse_args(&args, &COMMAND_OPTIONS)
            .err()
            .expect("refused")
            .message
    }

    #[test]
    fn parses_as_node_does() {
        let args = ["-qh", "--format=json", "a", "--", "--json"].map(str::to_owned);
        let parsed = parse_args(&args, &COMMAND_OPTIONS).expect("accepted");
        assert!(parsed.flag("quiet") && parsed.flag("help") && !parsed.flag("json"));
        assert_eq!(parsed.get("format").as_deref(), Some("json"));
        assert_eq!(parsed.positionals, ["a", "--json"]);
        assert_eq!(
            failure(&["--as-of"]),
            "Option '--as-of <value>' argument missing"
        );
        assert_eq!(
            failure(&["--help=1"]),
            "Option '-h, --help' does not take an argument"
        );
        assert!(failure(&["-qz"]).starts_with("Unknown option '-z'."));
        assert!(failure(&["--as-of", "-q"]).contains("ambiguous"));
    }

    #[test]
    fn parse_int_reads_a_leading_number() {
        assert_eq!(parse_int(" 12d"), Some(12.0));
        assert_eq!(parse_int("-3"), Some(-3.0));
        assert_eq!(parse_int("d"), None);
    }
}
