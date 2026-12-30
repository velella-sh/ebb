//! Ported from `src/data-bundle.ts`.

use std::fmt::Write as _;
use std::io::{Read, Write as _};
use std::path::Path;
use std::sync::LazyLock;

use flate2::{Compression, read::MultiGzDecoder, write::GzEncoder};
use regex::Regex;
use serde_json::{Map, Value, json};
use sha2::{Digest, Sha256};

pub use crate::data::ecosystems::BUNDLED_ECOSYSTEMS;
use crate::data_update::rule_output::rule_output;
use crate::errors::{EbbError, EbbErrorCode};
use crate::packed::compact_registry::decode_registry;
use crate::purl::js_cmp;
use crate::registry::{
    DEFAULT_MAX_REVIEW_AGE_DAYS, check_registry_v2, js_entries, js_number, js_string,
};
use crate::vers::semver::compare_strict_semver;

pub const DATA_BUNDLE_V2_SCHEMA_VERSION: &str = "ebb.data-bundle.v2";
pub const DATA_BUNDLE_SCHEMA_VERSION: &str = DATA_BUNDLE_V2_SCHEMA_VERSION;
pub const SUPPORTED_BUNDLE_SCHEMA_VERSIONS: [&str; 1] = [DATA_BUNDLE_V2_SCHEMA_VERSION];
/// Bundles that require an older Ebb than this predate `provenance.method`.
pub const LEGACY_BUNDLE_BEFORE: &str = "0.2.1";

const SHA_MAP_PATH: &str = "registry/github-actions-shas.json";
const MAX_SAFE_INTEGER: f64 = 9_007_199_254_740_991.0;

pub const DATA_SIGNER_ISSUER: &str = "https://token.actions.githubusercontent.com";
pub const DATA_SIGNER_IDENTITY_PATTERN: &str = r"^https://github\.com/velella-sh/ebb/\.github/workflows/data-release\.yml@refs/(?:tags/data-v\d{4}\.\d{2}\.\d{2}(?:\.\d+)?|heads/main)$";

/// The registries and the SHA map a complete bundle must carry.
pub fn required_bundle_paths() -> Vec<String> {
    BUNDLED_ECOSYSTEMS
        .iter()
        .map(|ecosystem| format!("registry/{ecosystem}.json"))
        .chain([SHA_MAP_PATH.to_owned()])
        .collect()
}

/// TypeScript's `DataBundleError`.
pub fn data_bundle_error(message: impl Into<String>) -> EbbError {
    EbbError::plain(EbbErrorCode::DataUnavailable, message)
}

fn write_canonical(value: &Value, out: &mut String) -> Result<(), EbbError> {
    match value {
        Value::Null | Value::Bool(_) | Value::String(_) => {
            write!(out, "{value}").expect("a string");
        }
        Value::Number(number) => {
            let number = number.as_f64().unwrap_or(f64::NAN);
            if !(number.fract() == 0.0 && number.abs() <= MAX_SAFE_INTEGER) {
                return Err(data_bundle_error(format!(
                    "Canonical JSON allows integers only, found {}.",
                    js_number(number)
                )));
            }
            out.push_str(&js_number(number));
        }
        Value::Array(items) => {
            out.push('[');
            for (i, item) in items.iter().enumerate() {
                if i > 0 {
                    out.push(',');
                }
                write_canonical(item, out)?;
            }
            out.push(']');
        }
        Value::Object(object) => {
            let mut entries: Vec<_> = js_entries(object);
            entries.sort_by(|(left, _), (right, _)| js_cmp(left, right));
            out.push('{');
            for (i, (key, item)) in entries.into_iter().enumerate() {
                if i > 0 {
                    out.push(',');
                }
                write!(out, "{}:", Value::from(key.as_str())).expect("a string");
                write_canonical(item, out)?;
            }
            out.push('}');
        }
    }
    Ok(())
}

/// Object keys sorted by UTF-16 code unit at every level, no insignificant whitespace, integers only.
pub fn canonical_json(value: &Value) -> Result<String, EbbError> {
    let mut out = String::new();
    write_canonical(value, &mut out)?;
    Ok(out)
}

pub(crate) fn hex(bytes: &[u8]) -> String {
    bytes.iter().fold(String::new(), |mut out, byte| {
        write!(out, "{byte:02x}").expect("a string");
        out
    })
}

pub fn sha256_hex(data: impl AsRef<[u8]>) -> String {
    hex(&Sha256::digest(data.as_ref()))
}

/// SHA-256 of the sorted "<path> <sha256>" lines.
pub fn compute_content_digest(files: &[Value]) -> String {
    let mut files: Vec<(String, String)> = files
        .iter()
        .map(|file| (js_string(file.get("path")), js_string(file.get("sha256"))))
        .collect();
    files.sort_by(|left, right| js_cmp(&left.0, &right.0));
    let lines: String = files
        .iter()
        .map(|(path, sha)| format!("{path} {sha}\n"))
        .collect();
    format!("sha256:{}", sha256_hex(lines))
}

/// SHA-256 and byte length of a file's canonical JSON.
fn describe_file(content: &Value) -> Result<(String, usize), EbbError> {
    let canonical = canonical_json(content)?;
    Ok((sha256_hex(&canonical), canonical.len()))
}

fn pattern(source: &str) -> Regex {
    Regex::new(source).expect("a constant pattern")
}

static VERSION_PATTERN: LazyLock<Regex> = LazyLock::new(|| {
    pattern(r"^[0-9]{4}\.(?:0[1-9]|1[0-2])\.(?:0[1-9]|[12][0-9]|3[01])(?:\.[1-9][0-9]*)?$")
});
static CREATED_AT_PATTERN: LazyLock<Regex> =
    LazyLock::new(|| pattern("^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}Z$"));
static SEMVER_PATTERN: LazyLock<Regex> =
    LazyLock::new(|| pattern(r"^[0-9]+\.[0-9]+\.[0-9]+(?:-[0-9A-Za-z.-]+)?$"));
static PATH_PATTERN: LazyLock<Regex> =
    LazyLock::new(|| pattern(r"^registry/[a-z0-9][a-z0-9-]*\.json$"));
static DIGEST_PATTERN: LazyLock<Regex> = LazyLock::new(|| pattern("^sha256:[a-f0-9]{64}$"));
static SHA_PATTERN: LazyLock<Regex> = LazyLock::new(|| pattern("^[a-f0-9]{64}$"));

#[derive(Clone, Debug, Default)]
pub struct BuildOptions {
    /// Repository root holding `registry/`.
    pub root: Option<String>,
    /// UTC time supplied by the caller, `YYYY-MM-DDTHH:MM:SSZ`.
    pub created_at: String,
    pub revision: Option<f64>,
    pub minimum_ebb_version: String,
    pub format: Option<String>,
    pub sequence: Option<f64>,
    /// Scopes the bundle to a single ecosystem.
    pub ecosystem: Option<String>,
}

pub fn bundle_version(created_at: &str, revision: Option<f64>) -> Result<String, EbbError> {
    if !CREATED_AT_PATTERN.is_match(created_at) {
        return Err(data_bundle_error(format!(
            "createdAt must be UTC like 2026-10-16T09:30:00Z, received \"{created_at}\"."
        )));
    }
    if revision.is_some_and(|r| !(r.fract() == 0.0 && r >= 1.0)) {
        return Err(data_bundle_error("revision must be a positive integer."));
    }
    let day = created_at[..10].replace('-', ".");
    Ok(match revision {
        None => day,
        Some(revision) => format!("{day}.{}", js_number(revision)),
    })
}

fn read_json(root: &Path, path: &str) -> Result<Value, EbbError> {
    let text = std::fs::read(root.join(path))?;
    let raw: Value = serde_json::from_str(&String::from_utf8_lossy(&text))
        .map_err(|error| EbbError::plain(EbbErrorCode::Internal, error.to_string()))?;
    let value = if path == SHA_MAP_PATH {
        raw
    } else {
        decode_registry(&raw)?
    };
    if !value.is_object() {
        return Err(data_bundle_error(format!("{path} must be a JSON object.")));
    }
    Ok(value)
}

/// Builds the data bundle from `registry/`: every registry validated, every file digested.
pub fn build_data_bundle(options: &BuildOptions) -> Result<Value, EbbError> {
    if options.format.as_deref().is_some_and(|f| f != "v2") {
        return Err(data_bundle_error("Unsupported bundle format. Use v2."));
    }
    let sequence = options.sequence.or(options.revision).unwrap_or(1.0);
    if !(sequence.fract() == 0.0 && sequence >= 1.0) {
        return Err(data_bundle_error(
            "The sequence number must be a positive integer.",
        ));
    }
    let root = match &options.root {
        Some(root) => Path::new(root).to_path_buf(),
        None => std::env::current_dir()?,
    };
    let version = bundle_version(&options.created_at, options.revision)?;
    let mut files = Map::new();
    let mut entries: Vec<Value> = Vec::new();
    let only = options.ecosystem.as_deref().filter(|e| !e.is_empty());
    let ecosystems = match only {
        Some(ecosystem) => vec![ecosystem],
        None => BUNDLED_ECOSYSTEMS.to_vec(),
    };

    for ecosystem in ecosystems {
        let path = format!("registry/{ecosystem}.json");
        let mut content = read_json(&root, &path)?;
        check_registry_v2(&content)?;
        let mut changed = false;
        let rules: Vec<Value> = content["rules"]
            .as_array()
            .into_iter()
            .flatten()
            .map(|rule| {
                let output = rule_output(rule);
                changed |= output != *rule;
                output
            })
            .collect();
        let count = rules.len();
        if changed {
            content["rules"] = rules.into();
            check_registry_v2(&content)?;
        }
        if content["ecosystem"] != ecosystem {
            return Err(data_bundle_error(format!(
                "{path} declares ecosystem \"{}\".",
                js_string(content.get("ecosystem"))
            )));
        }
        let (sha256, bytes) = describe_file(&content)?;
        let max_age = content
            .get("freshness")
            .and_then(|f| f.get("maxReviewAgeDays"))
            .cloned()
            .unwrap_or_else(|| DEFAULT_MAX_REVIEW_AGE_DAYS.into());
        entries.push(json!({
            "path": path,
            "kind": "registry",
            "ecosystem": ecosystem,
            "schemaVersion": content["schemaVersion"],
            "rules": count,
            "maxReviewAgeDays": max_age,
            "sha256": sha256,
            "bytes": bytes,
        }));
        files.insert(path, content);
    }

    if only.is_none() {
        let sha_map = read_json(&root, SHA_MAP_PATH)?;
        let (sha256, bytes) = describe_file(&sha_map)?;
        files.insert(SHA_MAP_PATH.to_owned(), sha_map);
        entries.push(
            json!({ "path": SHA_MAP_PATH, "kind": "sha-map", "sha256": sha256, "bytes": bytes }),
        );
    }

    entries
        .sort_by(|left, right| js_cmp(&js_string(left.get("path")), &js_string(right.get("path"))));

    let mut manifest = json!({
        "schemaVersion": DATA_BUNDLE_SCHEMA_VERSION,
        "sequence": sequence as i64,
        "version": version,
        "createdAt": options.created_at,
        "minimumEbbVersion": options.minimum_ebb_version,
        "contentDigest": compute_content_digest(&entries),
        "files": entries,
    });
    let digest_list: Vec<String> = entries
        .iter()
        .map(|e| {
            format!(
                "{} {}",
                js_string(e.get("path")),
                js_string(e.get("sha256"))
            )
        })
        .collect();
    let digests: Map<String, Value> = entries
        .iter()
        .map(|e| (js_string(e.get("path")), e["sha256"].clone()))
        .collect();
    manifest["digestList"] = digest_list.into();
    manifest["digests"] = digests.into();
    if let Some(ecosystem) = only {
        manifest["ecosystem"] = ecosystem.into();
    }
    Ok(json!({ "manifest": manifest, "files": files }))
}

/// The bytes that are signed and published.
pub fn serialize_data_bundle(bundle: &Value) -> Result<String, EbbError> {
    Ok(canonical_json(bundle)? + "\n")
}

/// Gzip. The deflate stream is zlib-rs's, so its bytes are not Node's.
pub fn compress_bundle(bytes: &[u8]) -> Vec<u8> {
    gzip(bytes, Compression::default())
}

pub(crate) fn gzip(bytes: &[u8], level: Compression) -> Vec<u8> {
    let mut encoder = GzEncoder::new(Vec::new(), level);
    encoder.write_all(bytes).expect("writing to memory");
    encoder.finish().expect("writing to memory")
}

pub(crate) fn is_gzip(data: &[u8]) -> bool {
    data.starts_with(&[0x1f, 0x8b])
}

pub(crate) fn gunzip(data: &[u8]) -> std::io::Result<Vec<u8>> {
    let mut out = Vec::new();
    MultiGzDecoder::new(data).read_to_end(&mut out)?;
    Ok(out)
}

/// Uncompressed text, whether or not the input is gzipped.
pub fn decompress_bundle(data: &[u8]) -> Result<String, EbbError> {
    let bytes = if is_gzip(data) {
        gunzip(data)?
    } else {
        data.to_vec()
    };
    Ok(String::from_utf8_lossy(&bytes).into_owned())
}

/// Numeric ordering of bundle versions such as 2026.10.16 and 2026.10.16.2.
pub fn compare_bundle_versions(left: &str, right: &str) -> f64 {
    let parts = |version: &str| -> Vec<f64> {
        version
            .split('.')
            .map(|part| {
                if part.is_empty() {
                    0.0
                } else {
                    part.trim().parse().unwrap_or(f64::NAN)
                }
            })
            .collect()
    };
    let (a, b) = (parts(left), parts(right));
    for index in 0..a.len().max(b.len()) {
        let difference = a.get(index).unwrap_or(&1.0) - b.get(index).unwrap_or(&1.0);
        if difference != 0.0 {
            return difference;
        }
    }
    0.0
}

#[derive(Clone, Debug, Default)]
pub struct RollbackCheckTarget {
    pub version: String,
    pub created_at: Option<String>,
    pub sequence: Option<f64>,
}

/// The reason when `incoming` is older than `current`.
pub fn check_rollback_guard(
    current: &RollbackCheckTarget,
    incoming: &RollbackCheckTarget,
    allow_downgrade: bool,
) -> Option<String> {
    if allow_downgrade {
        return None;
    }
    if let (Some(current), Some(incoming)) = (current.sequence, incoming.sequence)
        && incoming < current
    {
        return Some(format!(
            "Incoming bundle sequence {} is older than active sequence {}.",
            js_number(incoming),
            js_number(current)
        ));
    }
    let created =
        |target: &'_ RollbackCheckTarget| target.created_at.clone().filter(|at| !at.is_empty());
    if let (Some(current), Some(incoming)) = (created(current), created(incoming))
        && js_cmp(&incoming, &current).is_lt()
    {
        return Some(format!(
            "Incoming bundle created at {incoming} is older than active data created at {current}."
        ));
    }
    if !current.version.is_empty()
        && !incoming.version.is_empty()
        && compare_bundle_versions(&incoming.version, &current.version) < 0.0
    {
        return Some(format!(
            "Incoming bundle version {} is older than active version {}.",
            incoming.version, current.version
        ));
    }
    None
}

/// True for a published bundle whose registries use the pre-0.2.1 provenance shape.
pub fn is_legacy_bundle(manifest: &Value) -> bool {
    let minimum = js_string(manifest.get("minimumEbbVersion"));
    SEMVER_PATTERN.is_match(&minimum)
        && compare_strict_semver(&minimum, LEGACY_BUNDLE_BEFORE).is_ok_and(|order| order < 0)
}

/// A copy of a legacy registry with `provenance.method` filled in, and how many rules needed it.
fn with_legacy_method(content: &Value) -> (Value, usize) {
    let mut content = content.clone();
    let mut filled = 0;
    if let Some(rules) = content.get_mut("rules").and_then(Value::as_array_mut) {
        for rule in rules {
            let Some(provenance) = rule.get_mut("provenance").and_then(Value::as_object_mut) else {
                continue;
            };
            if provenance.contains_key("method") {
                continue;
            }
            filled += 1;
            let imported = provenance.get("importer").is_some_and(Value::is_string);
            let method = if imported { "imported" } else { "manual" };
            provenance.insert("method".to_owned(), method.into());
        }
    }
    (content, filled)
}

/// Converts a verified legacy bundle to the current contract: `(bundle, legacy, filled)`.
pub fn normalize_legacy_bundle(bundle: &Value) -> (Value, bool, usize) {
    if !is_legacy_bundle(&bundle["manifest"]) {
        return (bundle.clone(), false, 0);
    }
    let mut files = Map::new();
    let mut filled = 0;
    for (path, content) in bundle["files"].as_object().into_iter().flatten() {
        let (content, count) = if path.ends_with("-shas.json") {
            (content.clone(), 0)
        } else {
            with_legacy_method(content)
        };
        files.insert(path.clone(), content);
        filled += count;
    }
    (
        json!({ "manifest": bundle["manifest"], "files": files }),
        true,
        filled,
    )
}

/// Every listed file present with the listed digest, size and registry facts, and nothing extra.
pub fn data_bundle_integrity_problems(bundle: &Value) -> Vec<String> {
    let mut problems = Vec::new();
    let mut listed = std::collections::HashSet::new();
    let legacy = is_legacy_bundle(&bundle["manifest"]);
    let files: &[Value] = bundle["manifest"]["files"]
        .as_array()
        .map_or(&[], Vec::as_slice);
    for entry in files {
        let path = js_string(entry.get("path"));
        if !listed.insert(path.clone()) {
            problems.push(format!("{path} is listed twice."));
        }
        let Some(content) = bundle["files"].get(&path).filter(|c| !c.is_null()) else {
            problems.push(format!("{path} is listed but missing."));
            continue;
        };
        let (sha256, bytes) = match describe_file(content) {
            Ok(actual) => actual,
            Err(error) => {
                problems.push(format!("{path}: {}", error.message));
                continue;
            }
        };
        if entry["sha256"] != sha256.as_str() {
            problems.push(format!("{path} does not match its digest."));
        } else if entry["bytes"].as_f64() != Some(bytes as f64) {
            problems.push(format!(
                "{path} has {bytes} bytes, not {}.",
                js_string(entry.get("bytes"))
            ));
        }
        if entry["kind"] == "registry" {
            let normalized;
            let content = if legacy {
                normalized = with_legacy_method(content).0;
                &normalized
            } else {
                content
            };
            if let Err(error) = check_registry_v2(content) {
                problems.push(format!(
                    "{path} is not a valid registry: {}",
                    error.message.split('\n').next().unwrap_or_default()
                ));
                continue;
            }
            if content.get("ecosystem") != entry.get("ecosystem") {
                problems.push(format!(
                    "{path} declares ecosystem \"{}\", not \"{}\".",
                    js_string(content.get("ecosystem")),
                    js_string(entry.get("ecosystem"))
                ));
            }
            let count = content["rules"].as_array().map_or(0, Vec::len);
            if entry["rules"].as_f64() != Some(count as f64) {
                problems.push(format!(
                    "{path} has {count} rules, not {}.",
                    js_string(entry.get("rules"))
                ));
            }
        }
    }
    for (path, _) in bundle["files"].as_object().into_iter().flat_map(js_entries) {
        if !listed.contains(path) {
            problems.push(format!("{path} is present but not listed."));
        }
    }
    if bundle["manifest"]["contentDigest"] != compute_content_digest(files).as_str() {
        problems.push("The content digest does not match the listed files.".to_owned());
    }
    problems
}

fn manifest_problems(manifest: &Map<String, Value>) -> Vec<String> {
    let mut problems = Vec::new();
    let v2 = manifest.get("schemaVersion").and_then(Value::as_str)
        == Some(DATA_BUNDLE_V2_SCHEMA_VERSION);
    if !v2 {
        problems.push(format!(
            "Unsupported bundle format \"{}\".",
            js_string(manifest.get("schemaVersion"))
        ));
    }
    let fields: [(&str, &Regex, &str); 4] = [
        (
            "version",
            &VERSION_PATTERN,
            "The version must look like 2026.10.16.",
        ),
        (
            "createdAt",
            &CREATED_AT_PATTERN,
            "createdAt must be UTC like 2026-10-16T09:30:00Z.",
        ),
        (
            "minimumEbbVersion",
            &SEMVER_PATTERN,
            "minimumEbbVersion must be a semantic version.",
        ),
        (
            "contentDigest",
            &DIGEST_PATTERN,
            "The content digest is malformed.",
        ),
    ];
    for (key, pattern, problem) in fields {
        if !manifest
            .get(key)
            .and_then(Value::as_str)
            .is_some_and(|field| pattern.is_match(field))
        {
            problems.push(problem.to_owned());
        }
    }
    if v2 {
        if !manifest
            .get("sequence")
            .and_then(Value::as_f64)
            .is_some_and(|n| n.fract() == 0.0 && n >= 1.0)
        {
            problems.push("The sequence number must be a positive integer.".to_owned());
        }
        if manifest.get("digestList").is_some_and(|v| !v.is_array()) {
            problems.push("digestList must be an array of strings.".to_owned());
        }
        if manifest.get("ecosystem").is_some_and(|v| !v.is_string()) {
            problems.push("ecosystem must be a string.".to_owned());
        }
    }
    problems
}

/// The problem with one manifest file entry.
fn manifest_entry_problem(entry: &Value) -> Option<String> {
    let Some(path) = entry
        .get("path")
        .and_then(Value::as_str)
        .filter(|path| PATH_PATTERN.is_match(path))
    else {
        return Some("A manifest entry has an unsafe or missing path.".to_owned());
    };
    let well_formed = entry["sha256"]
        .as_str()
        .is_some_and(|sha| SHA_PATTERN.is_match(sha))
        && entry["bytes"].as_f64().is_some_and(|n| n.fract() == 0.0)
        && (entry["kind"] == "registry" || entry["kind"] == "sha-map");
    (!well_formed).then(|| format!("{path} has a malformed manifest entry."))
}

/// The shape of a parsed bundle; an empty list means integrity can be checked.
pub fn data_bundle_shape_problems(value: &Value) -> Vec<String> {
    let (Some(manifest), Some(contents)) = (
        value.get("manifest").and_then(Value::as_object),
        value.get("files").and_then(Value::as_object),
    ) else {
        return vec!["The bundle must have a manifest and files.".to_owned()];
    };
    let mut problems = manifest_problems(manifest);
    let Some(files) = manifest
        .get("files")
        .and_then(Value::as_array)
        .filter(|a| !a.is_empty())
    else {
        problems.push("The manifest lists no files.".to_owned());
        return problems;
    };
    problems.extend(files.iter().filter_map(manifest_entry_problem));
    for (path, content) in js_entries(contents) {
        if !PATH_PATTERN.is_match(path) || !content.is_object() {
            problems.push(format!("{path} is not a valid bundle file."));
        }
    }
    problems
}
