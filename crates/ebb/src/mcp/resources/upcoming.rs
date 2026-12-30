//! Ported from `src/mcp/resources/upcoming.ts`.

use serde_json::{Value, json};

use crate::errors::EbbError;
use crate::upcoming::{UpcomingOptions, upcoming};
use crate::validate::js::stringify;

/// The upcoming events in the resource's shape. The window defaults to ten years.
pub fn load_upcoming_events(options: &UpcomingOptions) -> Result<Value, EbbError> {
    let within = Value::from("10y");
    let found = upcoming(&UpcomingOptions {
        within: options.within.or(Some(&within)),
        ..*options
    })?;
    let events: Vec<Value> = found["items"]
        .as_array()
        .into_iter()
        .flatten()
        .map(|item| {
            let sources: Vec<Value> = item["sources"]
                .as_array()
                .into_iter()
                .flatten()
                .map(|source| json!({ "url": source["url"] }))
                .collect();
            json!({
                "ruleId": item["ruleId"],
                "purl": item["purl"],
                "event": item["event"],
                "deadline": item["deadline"],
                "daysLeft": item["daysLeft"],
                "replacement": item["replacement"],
                "sources": sources,
                "reviewedAt": item["reviewedAt"],
            })
        })
        .collect();
    Ok(json!({ "asOf": found["asOf"], "count": found["count"], "events": events }))
}

/// `+` and percent escapes of a query value.
fn decode(text: &str) -> String {
    let bytes = text.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut at = 0;
    while at < bytes.len() {
        let escape = bytes
            .get(at + 1..at + 3)
            .filter(|hex| bytes[at] == b'%' && hex.iter().all(u8::is_ascii_hexdigit))
            .and_then(|hex| u8::from_str_radix(std::str::from_utf8(hex).ok()?, 16).ok());
        match escape {
            Some(byte) => {
                out.push(byte);
                at += 3;
            }
            None => {
                out.push(if bytes[at] == b'+' { b' ' } else { bytes[at] });
                at += 1;
            }
        }
    }
    String::from_utf8_lossy(&out).into_owned()
}

/// The first non-empty value of a query parameter, as `URL.searchParams.get` reads it.
fn parameter(uri: &str, name: &str) -> Option<String> {
    let uri: String = uri
        .trim_end_matches(|c: char| c <= ' ')
        .chars()
        .filter(|c| !matches!(c, '\t' | '\n' | '\r'))
        .collect();
    let uri = uri.split('#').next()?;
    let (_, query) = uri.split_once('?')?;
    query
        .split('&')
        .map(|pair| pair.split_once('=').unwrap_or((pair, "")))
        .find(|(key, _)| decode(key) == name)
        .map(|(_, value)| decode(value))
        .filter(|value| !value.is_empty())
}

pub(super) fn read(uri: &str) -> Result<Value, EbbError> {
    let as_of = parameter(uri, "asOf");
    let within = parameter(uri, "within").map(Value::from);
    let ecosystem = parameter(uri, "ecosystem").map(|name| vec![name]);
    let result = load_upcoming_events(&UpcomingOptions {
        within: within.as_ref(),
        ecosystem: ecosystem.as_deref(),
        purls: None,
        as_of: as_of.as_deref(),
        rules: None,
    })?;
    Ok(json!({
        "contents": [{ "uri": uri, "mimeType": "application/json", "text": stringify(&result, 2) }],
    }))
}
