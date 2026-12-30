//! Ported from `src/cli/errors.ts`.

use crate::errors::{EbbError, EbbErrorCode, error_details, error_text};
use serde_json::{Map, Value};
use std::io::Write;

fn exit_code(code: EbbErrorCode) -> u8 {
    use EbbErrorCode::*;
    match code {
        DataUpdateFailed | Offline | NoNetwork | DnsFailure | ProxyError | RateLimited
        | CacheReadOnly => 1,
        InvalidPurl | InvalidVersion | InvalidDataVersion | DataUnavailable | InvalidDate
        | PackageFileNotFound | RuleNotFound | Internal => 2,
    }
}

#[derive(Default)]
pub struct CliErrorOptions<'a> {
    pub json: bool,
    pub remedy: Option<&'a str>,
    pub exit: Option<u8>,
    pub context: Option<&'a str>,
    pub legacy_fields: Option<Map<String, Value>>,
}

/// Writes the error and returns the exit code. A failed write is ignored, as `stream.write` is.
pub fn write_cli_error(stream: &mut dyn Write, error: &EbbError, options: CliErrorOptions) -> u8 {
    let mut details = error_details(error, options.remedy);
    if let Some(context) = options.context.filter(|c| !c.is_empty()) {
        details.message = format!("{context}: {}", details.message);
    }
    let text = if options.json {
        let fields = serde_json::to_value(&details).expect("strings serialize");
        let body = match options.legacy_fields {
            // `{ ...legacy, ok: false, error, ...details }`: a repeated key keeps its first position.
            Some(mut body) => {
                body.insert("ok".to_owned(), false.into());
                body.insert("error".to_owned(), details.message.clone().into());
                body.extend(fields.as_object().expect("a struct is an object").clone());
                body.into()
            }
            None => fields,
        };
        body.to_string()
    } else {
        error_text(&details)
    };
    let _ = writeln!(stream, "{text}");
    options.exit.unwrap_or_else(|| exit_code(details.code))
}

pub fn wants_json(args: &[impl AsRef<str>]) -> bool {
    let flags: Vec<&str> = args
        .iter()
        .map(AsRef::as_ref)
        .take_while(|a| *a != "--")
        .collect();
    flags.iter().enumerate().any(|(index, arg)| {
        *arg == "--json"
            || arg.to_lowercase() == "--format=json"
            || (*arg == "--format"
                && flags
                    .get(index + 1)
                    .is_some_and(|v| v.to_lowercase() == "json"))
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn wants_json_stops_at_the_separator() {
        assert!(wants_json(&["check", "--format", "JSON"]));
        assert!(wants_json(&["--format=Json"]));
        assert!(!wants_json(&["--", "--json"]));
    }

    #[test]
    fn writes_legacy_fields_before_details() {
        let mut out = Vec::new();
        let mut legacy = Map::new();
        legacy.insert("file".to_owned(), "a".into());
        let error = EbbError::new(EbbErrorCode::Offline, "no");
        let options = CliErrorOptions {
            json: true,
            legacy_fields: Some(legacy),
            ..Default::default()
        };
        assert_eq!(write_cli_error(&mut out, &error, options), 1);
        assert_eq!(
            String::from_utf8(out).unwrap(),
            "{\"file\":\"a\",\"ok\":false,\"error\":\"no\",\"code\":\"offline\",\"message\":\"no\",\"fix\":\"Remove --offline or EBB_OFFLINE to allow network updates.\",\"docs\":\"https://velella.sh/ebb/errors/#offline\"}\n"
        );
    }
}
