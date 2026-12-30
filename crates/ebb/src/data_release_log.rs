//! Ported from `src/data-release-log.ts`: a hash-chained log of data releases.

use serde_json::{Value, json};

use crate::data_bundle::{canonical_json, sha256_hex};
use crate::errors::EbbError;
use crate::registry::{PLAIN, js_number};

pub const RELEASE_LOG_SCHEMA: &str = "ebb.data-release-log.v1";

/// The `previous` value of the first entry.
pub fn release_log_genesis() -> String {
    format!("sha256:{}", "0".repeat(64))
}

/// TypeScript's `ReleaseLogError`.
pub fn release_log_error(message: impl Into<String>) -> EbbError {
    EbbError::plain(PLAIN, message)
}

const KEYS: [&str; 8] = [
    "bundleSha256",
    "contentDigest",
    "createdAt",
    "hash",
    "index",
    "previous",
    "schemaVersion",
    "version",
];

#[derive(Clone, Debug, Default)]
pub struct NewReleaseLogEntry {
    pub version: String,
    pub content_digest: String,
    pub bundle_sha256: String,
    pub created_at: String,
}

fn is_entry(value: &Value) -> bool {
    value.as_object().is_some_and(|entry| {
        entry.len() == KEYS.len()
            && KEYS.iter().all(|key| {
                entry.get(*key).is_some_and(|field| {
                    if *key == "index" {
                        field.is_number()
                    } else {
                        field.is_string()
                    }
                })
            })
    })
}

fn entry_hash(entry: &Value) -> Result<String, EbbError> {
    let mut body = entry.clone();
    if let Some(body) = body.as_object_mut() {
        body.remove("hash");
    }
    Ok(format!("sha256:{}", sha256_hex(canonical_json(&body)?)))
}

fn is_digest(value: &str) -> bool {
    value.strip_prefix("sha256:").is_some_and(|hex| {
        hex.len() == 64 && hex.bytes().all(|b| matches!(b, b'0'..=b'9' | b'a'..=b'f'))
    })
}

/// Parses and verifies a whole log, naming the first entry that does not hold.
pub fn verify_release_log(text: &str) -> Result<Vec<Value>, EbbError> {
    if !text.is_empty() && !text.ends_with('\n') {
        return Err(release_log_error("The log must end with a newline."));
    }
    let mut entries: Vec<Value> = Vec::new();
    let mut previous = release_log_genesis();
    let lines = text.strip_suffix('\n').map(|body| body.split('\n'));
    for (position, line) in lines.into_iter().flatten().enumerate() {
        let label = format!("Entry {}", position + 1);
        let fail = |rest: String| Err(release_log_error(format!("{label}{rest}")));
        let Ok(entry) = serde_json::from_str::<Value>(line) else {
            return fail(" is not valid JSON.".to_owned());
        };
        if !is_entry(&entry) {
            return fail(format!(
                " does not have exactly the fields of {RELEASE_LOG_SCHEMA}."
            ));
        }
        if line != canonical_json(&entry)? {
            return fail(" is not in canonical form.".to_owned());
        }
        let field = |key: &str| entry[key].as_str().unwrap_or_default();
        if field("schemaVersion") != RELEASE_LOG_SCHEMA {
            return fail(" has an unknown schemaVersion.".to_owned());
        }
        let index = entry["index"].as_f64().unwrap_or(f64::NAN);
        if index != (position + 1) as f64 {
            return fail(format!(" has index {}.", js_number(index)));
        }
        for key in ["contentDigest", "bundleSha256", "previous", "hash"] {
            if !is_digest(field(key)) {
                return fail(format!(" has a malformed {key}."));
            }
        }
        if field("previous") != previous {
            return fail(format!(
                " does not follow entry {position}: a past release was changed or removed."
            ));
        }
        let version = field("version");
        if entry_hash(&entry)? != field("hash") {
            return fail(format!(" ({version}) was changed after it was written."));
        }
        if entries.iter().any(|seen| seen["version"] == version) {
            return fail(format!(" repeats version {version}."));
        }
        previous = field("hash").to_owned();
        entries.push(entry);
    }
    Ok(entries)
}

/// The log with one entry added. A damaged log is never extended.
pub fn append_release_log(text: &str, next: &NewReleaseLogEntry) -> Result<String, EbbError> {
    let mut entries = verify_release_log(text)?;
    if entries
        .iter()
        .any(|seen| seen["version"] == next.version.as_str())
    {
        return Err(release_log_error(format!(
            "Version {} is already in the log.",
            next.version
        )));
    }
    let previous = entries
        .last()
        .and_then(|last| last["hash"].as_str())
        .map_or_else(release_log_genesis, str::to_owned);
    let mut entry = json!({
        "schemaVersion": RELEASE_LOG_SCHEMA,
        "index": entries.len() + 1,
        "version": next.version,
        "contentDigest": next.content_digest,
        "bundleSha256": next.bundle_sha256,
        "createdAt": next.created_at,
        "previous": previous,
    });
    entry["hash"] = entry_hash(&entry)?.into();
    entries.push(entry);
    entries
        .iter()
        .map(|entry| Ok(canonical_json(entry)? + "\n"))
        .collect()
}

/// True when `current` is `past` plus later entries and nothing earlier was touched.
pub fn extends_release_log(past: &str, current: &str) -> Result<bool, EbbError> {
    let before = verify_release_log(past)?;
    let after = verify_release_log(current)?;
    Ok(before.len() <= after.len()
        && before
            .iter()
            .zip(&after)
            .all(|(a, b)| a["hash"] == b["hash"]))
}
