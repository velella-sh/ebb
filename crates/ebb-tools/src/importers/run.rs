//! Runs an importer and returns reviewable drafts. Ported from `tools/importers/run.ts`.

use super::canonical::{canonical_identity_rule, canonical_rule};
use super::checkpoint::Checkpoint;
use super::summary::Counting;
use super::{Context, DRAFT_REVIEWER, Importer, Output, iso_date, noon};
use crate::http::{LiveContext, Transport};
use crate::recording::{self, ClaimPointers, Recorder, Replay, sha256};
use crate::{Error, Result, output};
use chrono::Utc;
use serde_json::{Map, Value, json};
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use velella_ebb::registry::registry_v2_issues;
use velella_ebb::types::registry::REGISTRY_V2_SCHEMA_VERSION;
use velella_ebb::validate::js::locale_compare;

fn is_slug(value: &str) -> bool {
    value.split('-').all(|part| {
        !part.is_empty()
            && part
                .bytes()
                .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit())
    })
}

/// The runner owns provenance: it stamps each rule with the run date and this importer's id, so an
/// importer cannot present its output as reviewed, and dates every source's `accessedAt`.
pub fn run_importer(importer: &dyn Importer, context: &dyn Context) -> Result<Value> {
    let name = format!("Importer \"{}\"", importer.id());
    if !is_slug(importer.id()) {
        return Err(Error(format!(
            "{name}: id must use lowercase letters, numbers, and hyphens."
        )));
    }
    if !is_slug(importer.ecosystem()) {
        return Err(Error(format!(
            "{name}: ecosystem must be a lowercase slug."
        )));
    }
    let drafted = match importer.import(context)? {
        Output::Table { table, notes } => return Ok(json!({ "table": table, "notes": notes })),
        Output::Drafts(drafted) => *drafted,
    };
    if drafted.notes.iter().any(|note| note.trim().is_empty()) {
        return Err(Error(format!(
            "{name}: must return rules and notes (a list of non-empty strings)."
        )));
    }

    let observed_at = iso_date(context.now());
    let mut rules = Vec::with_capacity(drafted.rules.len());
    for draft in drafted.rules {
        if draft.contains_key("provenance") {
            return Err(Error(format!(
                "{name}: draft rules must not set provenance; the runner stamps it."
            )));
        }
        let mut rule = canonical_identity_rule(draft)?;
        if let Some(Value::Array(sources)) = rule.get_mut("sources") {
            for source in sources.iter_mut().filter_map(Value::as_object_mut) {
                source.insert("accessedAt".to_owned(), json!(observed_at));
            }
        }
        rule.insert(
            "provenance".to_owned(),
            json!({
                "observedAt": observed_at,
                "reviewedAt": observed_at,
                "reviewer": DRAFT_REVIEWER,
                "reviewers": [DRAFT_REVIEWER],
                "method": importer.provenance_method(),
                "importer": importer.id(),
            }),
        );
        rules.push(canonical_rule(rule));
    }
    let id = |rule: &Map<String, Value>| {
        rule.get("id")
            .and_then(Value::as_str)
            .unwrap_or_default()
            .to_owned()
    };
    rules.sort_by(|left, right| locale_compare(&id(left), &id(right)));

    let mut registry = json!({
        "schemaVersion": REGISTRY_V2_SCHEMA_VERSION,
        "ecosystem": importer.ecosystem(),
        "rules": rules,
    });
    if let Some(context) = &drafted.support_context {
        registry["supportContext"] = context.clone();
    }
    let issues = registry_v2_issues(&registry);
    if !issues.is_empty() {
        let list: Vec<String> = issues.iter().take(20).map(|i| format!("- {i}")).collect();
        return Err(Error(format!(
            "{name} produced invalid draft rules:\n{}",
            list.join("\n")
        )));
    }

    let mut drafts = Map::new();
    let mut put = |key: &str, value: Option<Value>| {
        if let Some(value) = value {
            drafts.insert(key.to_owned(), value);
        }
    };
    put("importer", Some(json!(importer.id())));
    put("ecosystem", Some(json!(importer.ecosystem())));
    put("observedAt", Some(json!(observed_at)));
    put("rules", Some(registry["rules"].take()));
    put("notes", Some(json!(drafted.notes)));
    put("sourceRows", drafted.source_rows.map(Value::from));
    put("supportContext", drafted.support_context);
    put("observedPurls", drafted.observed_purls.map(Value::from));
    put(
        "dependencyParents",
        drafted
            .dependency_parents
            .map(serde_json::to_value)
            .transpose()?,
    );
    put("declarationEntries", drafted.declaration_entries);
    put("declarationsAbsent", drafted.declarations_absent);
    Ok(Value::Object(drafts))
}

#[derive(Default)]
pub struct Options {
    /// Read from the network and save everything read to this file.
    pub record: Option<PathBuf>,
    /// Read only from this recording; the network is never used.
    pub replay: Option<PathBuf>,
    /// Save one fingerprint of all source responses.
    pub source_hash: Option<PathBuf>,
    /// Directory, key and request cap of a resumable scan.
    pub checkpoint: Option<(PathBuf, String, u64)>,
    /// Run date (YYYY-MM-DD). Defaults to today, or to the recording's date when replaying.
    pub now: Option<String>,
    pub claim_pointers: Option<ClaimPointers>,
}

/// Importers whose GitHub reads may carry the workflow token.
const GITHUB_IMPORTERS: [&str; 7] = [
    "declared",
    "actions-archived",
    "rubygems-archived",
    "swiftpm-archived",
    "container-tags",
    "runner-images",
    "terraform-1",
];

/// Collects a hash of every response, for `--source-hash`.
struct Hashing<'a> {
    inner: &'a dyn Context,
    responses: Mutex<Vec<String>>,
}

impl Context for Hashing<'_> {
    fn now(&self) -> chrono::DateTime<Utc> {
        self.inner.now()
    }

    fn fetch_text(&self, url: &str, options: &super::FetchOptions) -> Result<String> {
        let text = self.inner.fetch_text(url, options)?;
        let entry = serde_json::to_string(&(url, &options.body, &text))?;
        self.responses
            .lock()
            .unwrap_or_else(|p| p.into_inner())
            .push(sha256(entry.as_bytes()));
        Ok(text)
    }
}

fn dispatch(
    importer: &dyn Importer,
    context: &dyn Context,
    source_hash: Option<&Path>,
) -> Result<Value> {
    let Some(path) = source_hash else {
        return run_importer(importer, context);
    };
    let hashing = Hashing {
        inner: context,
        responses: Mutex::default(),
    };
    let result = run_importer(importer, &hashing)?;
    let mut responses = hashing
        .responses
        .into_inner()
        .unwrap_or_else(|p| p.into_inner());
    responses.sort();
    output::write_file(path, sha256(responses.join("\n").as_bytes()) + "\n")?;
    Ok(result)
}

/// Runs an importer live, while recording, or from a recording. Also returns the counted reads.
pub fn execute(
    importer: &dyn Importer,
    transport: &Transport,
    options: &Options,
) -> Result<(Value, u64, u64)> {
    if options.record.is_some() && options.replay.is_some() {
        return Err(Error::new("Use either --record or --replay, not both."));
    }
    let now = options.now.as_deref().map(noon).transpose()?;
    let claims = options
        .claim_pointers
        .unwrap_or(recording::no_claim_pointers);
    let counted = |context: &dyn Context| {
        let counting = Counting::new(context);
        let result = dispatch(importer, &counting, options.source_hash.as_deref())?;
        Ok((
            result,
            counting.requests.into_inner(),
            counting.bytes.into_inner(),
        ))
    };

    if let Some(path) = &options.replay {
        let recorded = recording::read(path)?;
        if recorded.importer != importer.id() {
            return Err(Error(format!(
                "Recording is for \"{}\", not \"{}\".",
                recorded.importer,
                importer.id()
            )));
        }
        let replay = Replay::new(recorded, now)?;
        let result = counted(&replay)?;
        let unused = replay.unused();
        if !unused.is_empty() {
            return Err(Error(format!(
                "Recording has responses the importer no longer reads: {}. Record it again.",
                unused.join(", ")
            )));
        }
        return Ok(result);
    }

    let token = GITHUB_IMPORTERS
        .contains(&importer.id())
        .then(|| {
            std::env::var("GH_TOKEN")
                .or_else(|_| std::env::var("GITHUB_TOKEN"))
                .ok()
        })
        .flatten();
    let live = LiveContext::new(transport, now.unwrap_or_else(Utc::now), token);
    let checkpoint = options
        .checkpoint
        .as_ref()
        .map(|(directory, key, cap)| Checkpoint::new(&live, directory, key, *cap))
        .transpose()?;
    let context: &dyn Context = match &checkpoint {
        Some(checkpoint) => checkpoint,
        None => &live,
    };
    let Some(path) = &options.record else {
        return counted(context);
    };
    let recorder = Recorder::new(context, claims);
    let result = counted(&recorder);
    recording::write(path, &recorder.recording(importer.id()), claims, false)?;
    result
}
