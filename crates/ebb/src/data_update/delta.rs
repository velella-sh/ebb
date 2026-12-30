//! Ported from `src/data-update/delta.ts`: a deterministic block-copy delta between two bundles.

use std::collections::HashMap;

use flate2::Compression;
use serde_json::{Value, json};

use super::types::update_failed;
use crate::data_bundle::{canonical_json, gzip, sha256_hex};
use crate::data_signature::{base64_decode, base64_encode};
use crate::errors::EbbError;
use crate::registry::js_string;

pub const DATA_DELTA_SCHEMA_VERSION: &str = "ebb.data-delta.v1";
pub const MAX_DELTA_OPERATIONS: usize = 100_000;
pub const MAX_DELTA_OUTPUT_BYTES: usize = 20 * 1024 * 1024;
/// The default budget, and all that 0.3.x readers accept.
pub const MAX_DELTA_MEMORY_BYTES: usize = 32 * 1024 * 1024;
/// What `ebb update` accepts: two bundles at the output limit.
pub const LARGE_DELTA_MEMORY_BYTES: usize = 2 * MAX_DELTA_OUTPUT_BYTES;
const MAXIMUM_DELTA_BYTES: usize = 8 * 1024 * 1024;
const BLOCK_BYTES: usize = 32;

/// TypeScript's `DataDeltaError`.
fn delta_error(message: impl Into<String>) -> EbbError {
    update_failed(message)
}

/// The manifest fields that identify a bundle.
fn bundle_identity(bytes: &[u8], label: &str) -> Result<Value, EbbError> {
    let parsed: Value = serde_json::from_str(&String::from_utf8_lossy(bytes))
        .map_err(|_| delta_error(format!("The {label} bundle is not valid JSON.")))?;
    let manifest = &parsed["manifest"];
    let strings = ["version", "createdAt", "contentDigest", "minimumEbbVersion"];
    if manifest["schemaVersion"] != "ebb.data-bundle.v2"
        || !manifest["sequence"].is_number()
        || !strings.iter().all(|key| manifest[*key].is_string())
    {
        return Err(delta_error(format!(
            "The {label} bundle does not have an ebb.data-bundle.v2 manifest."
        )));
    }
    Ok(manifest.clone())
}

pub fn serialize_data_delta(delta: &Value) -> Result<String, EbbError> {
    Ok(canonical_json(delta)? + "\n")
}

/// A safe integer of at least `minimum`.
fn count(value: &Value, minimum: u64) -> Option<usize> {
    let number = value.as_f64()?;
    (number.fract() == 0.0 && number >= minimum as f64 && number <= 9_007_199_254_740_991.0)
        .then_some(number as usize)
}

fn is_sha256(value: &str) -> bool {
    value.len() == 64
        && value
            .bytes()
            .all(|b| matches!(b, b'0'..=b'9' | b'a'..=b'f'))
}

/// Checks the schema, bounds and memory budget without allocating the target.
pub fn validate_data_delta_manifest(
    manifest: &Value,
    base_bytes: usize,
    memory_bytes: usize,
) -> Result<(), EbbError> {
    if !manifest.is_object() {
        return Err(delta_error("The delta manifest is not an object."));
    }
    if manifest["schemaVersion"] != DATA_DELTA_SCHEMA_VERSION {
        return Err(delta_error(format!(
            "Unsupported schema for delta: {}.",
            js_string(manifest.get("schemaVersion"))
        )));
    }
    // (bytes) of a complete identity.
    let identity = |label: &str, row: &Value| -> Result<usize, EbbError> {
        if !row.is_object() {
            return Err(delta_error(format!(
                "The delta {label} identity is missing."
            )));
        }
        let bytes = count(&row["bytes"], 0);
        let complete = ["version", "createdAt", "contentDigest", "sha256"]
            .iter()
            .all(|key| row[*key].is_string())
            && count(&row["sequence"], 1).is_some();
        let (true, Some(bytes)) = (complete, bytes) else {
            return Err(delta_error(format!(
                "The delta {label} identity is incomplete."
            )));
        };
        if !is_sha256(row["sha256"].as_str().unwrap_or_default()) {
            return Err(delta_error(format!(
                "The delta {label} SHA-256 is invalid."
            )));
        }
        if bytes > MAX_DELTA_OUTPUT_BYTES {
            return Err(delta_error(format!(
                "The delta {label} bundle is larger than {MAX_DELTA_OUTPUT_BYTES} bytes."
            )));
        }
        Ok(bytes)
    };
    let base = identity("base", &manifest["base"])?;
    let target = &manifest["target"];
    let target_bytes = identity("target", target)?;
    if !target["minimumEbbVersion"].is_string() {
        return Err(delta_error(
            "The delta target minimumEbbVersion is missing.",
        ));
    }
    let signature = &target["signature"];
    if !signature.is_object() {
        return Err(delta_error(
            "The delta target signature reference is missing.",
        ));
    }
    if signature["name"].as_str().is_none_or(str::is_empty)
        || !signature["sha256"].as_str().is_some_and(is_sha256)
    {
        return Err(delta_error(
            "The delta target signature reference is invalid.",
        ));
    }
    if count(&manifest["operationCount"], 0).is_none_or(|n| n > MAX_DELTA_OPERATIONS) {
        return Err(delta_error(format!(
            "The delta operation count must be between 0 and {MAX_DELTA_OPERATIONS}."
        )));
    }
    let (Some(copies), Some(inserts)) = (
        count(&manifest["copyBytes"], 0),
        count(&manifest["insertBytes"], 0),
    ) else {
        return Err(delta_error("The delta byte counters are invalid."));
    };
    if copies.checked_add(inserts) != Some(target_bytes) {
        return Err(delta_error(
            "The delta byte counters do not add up to the target size.",
        ));
    }
    if base_bytes.max(base) + target_bytes > memory_bytes {
        return Err(delta_error(format!(
            "The delta exceeds the {memory_bytes}-byte memory budget."
        )));
    }
    Ok(())
}

enum Built {
    Copy { from: usize, to: usize, at: usize },
    Insert { at: usize, data: String },
}

/// A block-copy delta, or `None` when compressed delivery is not smaller.
pub fn create_data_delta(
    base: &[u8],
    target: &[u8],
    signature_name: &str,
    signature: &[u8],
) -> Result<Option<Value>, EbbError> {
    let base_manifest = bundle_identity(base, "base")?;
    let target_manifest = bundle_identity(target, "target")?;
    if base.len() > MAX_DELTA_OUTPUT_BYTES
        || target.len() > MAX_DELTA_OUTPUT_BYTES
        || base.len() + target.len() > LARGE_DELTA_MEMORY_BYTES
    {
        return Ok(None);
    }
    if signature_name.is_empty() {
        return Err(delta_error("The target signature name is required."));
    }

    let mut index: HashMap<&[u8], usize> = HashMap::new();
    for (block, bytes) in base.as_chunks::<BLOCK_BYTES>().0.iter().enumerate() {
        index.entry(bytes.as_slice()).or_insert(block * BLOCK_BYTES);
    }

    let mut operations: Vec<Built> = Vec::new();
    let (mut copy_bytes, mut insert_bytes) = (0, 0);
    let (mut offset, mut literal) = (0, 0);
    let flush = |operations: &mut Vec<Built>, literal: usize, end: usize| {
        if end > literal {
            operations.push(Built::Insert {
                at: literal,
                data: base64_encode(&target[literal..end]),
            });
        }
        end.saturating_sub(literal)
    };

    while offset < target.len() {
        let found = target
            .get(offset..offset + BLOCK_BYTES)
            .and_then(|key| index.get(key));
        let Some(&from) = found else {
            offset += 1;
            if operations.len() >= MAX_DELTA_OPERATIONS {
                return Ok(None);
            }
            continue;
        };
        let length = BLOCK_BYTES
            + base[from + BLOCK_BYTES..]
                .iter()
                .zip(&target[offset + BLOCK_BYTES..])
                .take_while(|(a, b)| a == b)
                .count();
        insert_bytes += flush(&mut operations, literal, offset);
        literal = offset + length;
        match operations.last_mut() {
            Some(Built::Copy { from: last, to, at })
                if *to == from && *at + (*to - *last) == offset =>
            {
                *to = from + length
            }
            _ => operations.push(Built::Copy {
                from,
                to: from + length,
                at: offset,
            }),
        }
        copy_bytes += length;
        offset += length;
        if operations.len() > MAX_DELTA_OPERATIONS {
            return Ok(None);
        }
    }
    insert_bytes += flush(&mut operations, literal, target.len());
    if operations.len() > MAX_DELTA_OPERATIONS {
        return Ok(None);
    }

    let operations: Vec<Value> = operations
        .into_iter()
        .map(|operation| match operation {
            Built::Copy { from, to, at } => {
                json!({ "op": "copy", "from": from, "to": to, "at": at })
            }
            Built::Insert { at, data } => json!({ "op": "insert", "at": at, "data": data }),
        })
        .collect();
    let identity = |manifest: &Value, bytes: &[u8]| {
        json!({
            "version": manifest["version"],
            "sequence": manifest["sequence"],
            "createdAt": manifest["createdAt"],
            "contentDigest": manifest["contentDigest"],
            "bytes": bytes.len(),
            "sha256": sha256_hex(bytes),
        })
    };
    let mut described = identity(&target_manifest, target);
    described["minimumEbbVersion"] = target_manifest["minimumEbbVersion"].clone();
    described["signature"] = json!({ "name": signature_name, "sha256": sha256_hex(signature) });
    let delta = json!({
        "manifest": {
            "schemaVersion": DATA_DELTA_SCHEMA_VERSION,
            "base": identity(&base_manifest, base),
            "target": described,
            "operationCount": operations.len(),
            "copyBytes": copy_bytes,
            "insertBytes": insert_bytes,
        },
        "operations": operations,
    });
    validate_data_delta_manifest(&delta["manifest"], base.len(), LARGE_DELTA_MEMORY_BYTES)?;
    let text = serialize_data_delta(&delta)?;
    if gzip(text.as_bytes(), Compression::best()).len() >= gzip(target, Compression::best()).len() {
        return Ok(None);
    }
    Ok(Some(delta))
}

pub fn parse_data_delta(bytes: &[u8], memory_bytes: usize) -> Result<Value, EbbError> {
    if bytes.len() > MAXIMUM_DELTA_BYTES {
        return Err(delta_error(format!(
            "The delta file is larger than the {MAXIMUM_DELTA_BYTES}-byte limit."
        )));
    }
    let mut parsed: Value = serde_json::from_str(&String::from_utf8_lossy(bytes))
        .map_err(|_| delta_error("The delta file is not valid JSON."))?;
    if !parsed.is_object() {
        return Err(delta_error("The delta file is not an object."));
    }
    if matches!(parsed["manifest"], Value::Null | Value::Bool(false))
        || !parsed["operations"].is_array()
    {
        return Err(delta_error(
            "The delta file must have a manifest and operations.",
        ));
    }
    validate_data_delta_manifest(&parsed["manifest"], 0, memory_bytes)?;
    Ok(json!({ "manifest": parsed["manifest"].take(), "operations": parsed["operations"].take() }))
}

pub fn delta_base_matches(delta: &Value, base_bytes: &[u8]) -> bool {
    let base = &delta["manifest"]["base"];
    base["bytes"].as_f64() == Some(base_bytes.len() as f64)
        && base["sha256"] == sha256_hex(base_bytes).as_str()
        && bundle_identity(base_bytes, "base").is_ok_and(|manifest| {
            ["version", "createdAt", "contentDigest"]
                .iter()
                .all(|key| manifest[*key] == base[*key])
                && manifest["sequence"].as_f64() == base["sequence"].as_f64()
        })
}

pub fn check_delta_target_signature(
    delta: &Value,
    signature: &[u8],
    name: Option<&str>,
) -> Result<(), EbbError> {
    let expected = &delta["manifest"]["target"]["signature"];
    if let Some(name) = name
        && expected["name"] != name
    {
        return Err(delta_error(format!(
            "The target signature asset is {name}, but the delta names {}.",
            js_string(expected.get("name"))
        )));
    }
    if expected["sha256"] != sha256_hex(signature).as_str() {
        return Err(delta_error(
            "Signature mismatch: the target signature does not match the digest named in the delta.",
        ));
    }
    Ok(())
}

enum Prepared {
    Copy(usize, usize),
    Insert(Vec<u8>),
}

/// Validates all ranges and budgets first, then reconstructs and verifies the exact target bytes.
pub fn reconstruct_data_delta(
    delta: &Value,
    base: &[u8],
    memory_bytes: usize,
) -> Result<Vec<u8>, EbbError> {
    let manifest = &delta["manifest"];
    validate_data_delta_manifest(manifest, base.len(), memory_bytes)?;
    if !delta_base_matches(delta, base) {
        return Err(delta_error(
            "The supplied base bundle does not match the delta base identity.",
        ));
    }
    let operations: &[Value] = delta["operations"].as_array().map_or(&[], Vec::as_slice);
    if Some(operations.len()) != count(&manifest["operationCount"], 0) {
        return Err(delta_error(
            "The delta operation count does not match its manifest.",
        ));
    }
    let target = &manifest["target"];
    let size = count(&target["bytes"], 0).unwrap_or_default();
    let past = || delta_error("The delta writes past the declared target size.");
    let bad_base64 = || delta_error("The delta contains bad base64 insert data.");
    let (mut offset, mut copies, mut inserts) = (0, 0, 0);
    let mut prepared = Vec::new();
    for operation in operations {
        if !operation.is_object() && !operation.is_array() {
            return Err(delta_error("The delta contains an invalid operation."));
        }
        if count(&operation["at"], 0) != Some(offset) {
            return Err(delta_error(
                "Delta operations must be ordered and contiguous from offset 0.",
            ));
        }
        if operation["op"] == "copy" {
            let (Some(from), Some(to)) = (count(&operation["from"], 0), count(&operation["to"], 1))
            else {
                return Err(delta_error("The delta contains an invalid copy range."));
            };
            if to <= from {
                return Err(delta_error("The delta contains an invalid copy range."));
            }
            if to > base.len() {
                return Err(delta_error("A delta copy range exceeds the base bundle."));
            }
            if offset + (to - from) > size {
                return Err(past());
            }
            copies += to - from;
            offset += to - from;
            prepared.push(Prepared::Copy(from, to));
        } else if operation["op"] == "insert" {
            let Some(data) = operation["data"].as_str().filter(|d| !d.is_empty()) else {
                return Err(delta_error(
                    "The delta contains an empty or invalid insert.",
                ));
            };
            // Canonical base64 is exactly what re-encodes to itself.
            let bytes = base64_decode(data);
            if base64_encode(&bytes) != data {
                return Err(bad_base64());
            }
            if offset + bytes.len() > size {
                return Err(past());
            }
            inserts += bytes.len();
            offset += bytes.len();
            prepared.push(Prepared::Insert(bytes));
        } else {
            return Err(delta_error("The delta contains an unknown operation."));
        }
    }
    if offset != size {
        return Err(delta_error(
            "The delta output size does not match its manifest.",
        ));
    }
    if Some(copies) != count(&manifest["copyBytes"], 0)
        || Some(inserts) != count(&manifest["insertBytes"], 0)
    {
        return Err(delta_error(
            "The delta byte counters do not match its operations.",
        ));
    }

    let mut output = Vec::with_capacity(size);
    for operation in prepared {
        match operation {
            Prepared::Copy(from, to) => output.extend_from_slice(&base[from..to]),
            Prepared::Insert(data) => output.extend_from_slice(&data),
        }
    }
    if target["sha256"] != sha256_hex(&output).as_str() {
        return Err(delta_error(
            "The reconstructed target digest does not match the delta SHA-256.",
        ));
    }
    let found = bundle_identity(&output, "target")?;
    let same = ["version", "createdAt", "contentDigest", "minimumEbbVersion"]
        .iter()
        .all(|key| found[*key] == target[*key])
        && found["sequence"].as_f64() == target["sequence"].as_f64();
    if !same {
        return Err(delta_error(
            "The reconstructed target bundle does not match the delta target identity.",
        ));
    }
    Ok(output)
}
