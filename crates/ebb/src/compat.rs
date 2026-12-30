//! Ported from `src/compat.ts`. Rows, queries and results are JSON values in TypeScript key order.
//!
//! The joint queries are in submodules: `gpu`, `kubernetes` and `joint` (framework and database driver rows).

mod gpu;
mod joint;
mod kubernetes;

use std::collections::HashMap;
use std::sync::{Arc, LazyLock};

use indexmap::{IndexMap, IndexSet};
use regex::Regex;
use serde_json::{Map, Value, json};

use crate::errors::{EbbError, EbbErrorCode};
use crate::purl::{js_cmp, purl_identity};
use crate::registry::parse_day;
use crate::vers::{
    Comparator, VersRange, format_vers, js_sort, parse_vers, vers_contains, version_scheme,
};

/// The tables shipped with the crate, in file name order. A test compares the list with `registry/tables`.
/// They are read through `embedded/`, so a packaged crate holds them.
const BUNDLED: [(&str, &str); 8] = [
    (
        "bioconductor-lifecycle.compat.json",
        include_str!("../embedded/registry/tables/bioconductor-lifecycle.compat.json"),
    ),
    (
        "build-tools.compat.json",
        include_str!("../embedded/registry/tables/build-tools.compat.json"),
    ),
    (
        "database-driver-compatibility.compat.json",
        include_str!("../embedded/registry/tables/database-driver-compatibility.compat.json"),
    ),
    (
        "gpu-compatibility.compat.json",
        include_str!("../embedded/registry/tables/gpu-compatibility.compat.json"),
    ),
    (
        "javascript-compatibility.compat.json",
        include_str!("../embedded/registry/tables/javascript-compatibility.compat.json"),
    ),
    (
        "kubernetes-compatibility.compat.json",
        include_str!("../embedded/registry/tables/kubernetes-compatibility.compat.json"),
    ),
    (
        "runtime-support-declared.compat.json",
        include_str!("../embedded/registry/tables/runtime-support-declared.compat.json"),
    ),
    (
        "runtime-support.compat.json",
        include_str!("../embedded/registry/tables/runtime-support.compat.json"),
    ),
];

fn text<'a>(value: &'a Value, key: &str) -> &'a str {
    value[key].as_str().unwrap_or_default()
}

fn list<'a>(value: &'a Value, key: &str) -> &'a [Value] {
    value[key].as_array().map_or(&[][..], Vec::as_slice)
}

/// `row[key] ?? null`.
fn or_null(value: &Value, key: &str) -> Value {
    value.get(key).cloned().unwrap_or(Value::Null)
}

fn invalid_version(message: String) -> EbbError {
    EbbError::new(EbbErrorCode::InvalidVersion, message)
}

fn invalid_date(message: String) -> EbbError {
    EbbError::new(EbbErrorCode::InvalidDate, message)
}

fn pattern(text: &str) -> Regex {
    Regex::new(text).expect("a constant pattern")
}

fn is_date_shaped(value: &str) -> bool {
    static SHAPE: LazyLock<Regex> = LazyLock::new(|| pattern(r"^[0-9]{4}-[0-9]{2}-[0-9]{2}$"));
    SHAPE.is_match(value)
}

/// The options every query carries.
struct Filters<'a> {
    evidence: &'a str,
    scope: &'a str,
    as_of: Option<&'a str>,
    observed_at: Option<&'a str>,
}

impl<'a> Filters<'a> {
    fn of(query: &'a Value) -> Self {
        Self {
            evidence: query["evidence"]
                .as_str()
                .or_else(|| query["kind"].as_str())
                .unwrap_or("all"),
            scope: query["scope"].as_str().unwrap_or("runtime"),
            as_of: query["asOf"].as_str(),
            observed_at: query["observedAt"].as_str(),
        }
    }

    /// The tail of a normalized query.
    fn write(&self, query: &mut Value) {
        query["evidence"] = self.evidence.into();
        query["scope"] = self.scope.into();
        query["asOf"] = json!(self.as_of);
        query["observedAt"] = json!(self.observed_at);
    }
}

struct Requirement {
    purl: String,
    range: VersRange,
    text: String,
}

struct Compiled {
    row: Arc<Value>,
    /// The canonical identity of the row's subject.
    identity: String,
    subject: VersRange,
    subject_text: String,
    requirements: Vec<Requirement>,
    scope: String,
    kind: String,
    source_id: String,
    lineage: String,
    id: String,
    group: String,
    observed_at: String,
}

impl Compiled {
    /// The requirements on one runtime.
    fn of<'a>(&'a self, purl: &'a str) -> impl Iterator<Item = &'a Requirement> {
        self.requirements
            .iter()
            .filter(move |requirement| requirement.purl == purl)
    }

    fn all_match(&self, purl: &str, version: &str) -> Result<bool, EbbError> {
        for requirement in self.of(purl) {
            if !matches(&requirement.range, version)? {
                return Ok(false);
            }
        }
        Ok(true)
    }

    fn range_text(&self, purl: &str) -> String {
        self.of(purl)
            .map(|requirement| requirement.text.as_str())
            .collect::<Vec<_>>()
            .join("|")
    }

    fn withdrawn(&self) -> bool {
        self.row["withdrawn"] == true
    }

    fn effective_at(&self, day: Option<&str>) -> bool {
        let Some(day) = day else { return true };
        let bound = |key: &str| self.row.get(key).and_then(Value::as_str);
        !(bound("effectiveAt").is_some_and(|at| day != at)
            || bound("effectiveFrom").is_some_and(|from| js_cmp(day, from).is_lt())
            || bound("effectiveTo").is_some_and(|to| js_cmp(day, to).is_gt()))
    }

    fn specificity(&self) -> u8 {
        let exact = self
            .subject
            .constraints
            .iter()
            .any(|constraint| constraint.comparator == Comparator::Equal);
        if exact { 2 } else { 1 }
    }
}

fn hash(value: &str) -> String {
    let digest = value.encode_utf16().fold(0x811c_9dc5_u32, |digest, unit| {
        (digest ^ u32::from(unit)).wrapping_mul(0x0100_0193)
    });
    format!("{digest:08x}")
}

fn matches(range: &VersRange, version: &str) -> Result<bool, EbbError> {
    if range.all {
        (version_scheme(&range.scheme)?.compare)(version, version)?;
    }
    vers_contains(range, version)
}

/// A release of a runtime whose prereleases carry no documented support, when `runtime` is one.
fn plain_runtime(runtime: &str, version: &str) -> Option<bool> {
    static NODE: LazyLock<Regex> =
        LazyLock::new(|| pattern(r"^v?[0-9]+(?:\.[0-9]+){0,2}(?:\+[0-9A-Za-z_.-]+)?$"));
    static PYTHON: LazyLock<Regex> = LazyLock::new(|| pattern(r"^[0-9]+(?:\.[0-9]+){0,2}$"));
    match runtime {
        "pkg:generic/nodejs" => Some(NODE.is_match(version)),
        "pkg:generic/python" => Some(PYTHON.is_match(version)),
        _ => None,
    }
}

fn can_use(row: &Value, runtime: &str, version: &str) -> bool {
    row["kind"] == "documented" || plain_runtime(runtime, version).unwrap_or(true)
}

fn is_stable_runtime(runtime: &str, version: &str) -> bool {
    static PRERELEASE: LazyLock<Regex> = LazyLock::new(|| {
        pattern(
            r"(?i)(?:[0-9][-.]?(?:alpha|beta|preview|pre|dev|rc|a|b)[0-9]*)(?:[-.+]|$)|[0-9]-[A-Za-z]",
        )
    });
    plain_runtime(runtime, version).unwrap_or_else(|| !PRERELEASE.is_match(version))
}

fn sorted(mut items: Vec<String>) -> Vec<String> {
    items.sort_by(|a, b| js_cmp(a, b));
    items
}

fn compile_row(row: &Value) -> Result<Compiled, EbbError> {
    let scope = row["scope"].as_str().unwrap_or("runtime");
    let source = &row["source"];
    let named = |keys: &[&str]| keys.iter().find_map(|key| source[*key].as_str());
    let source_text = named(&["id", "lineage", "url"]).unwrap_or_default();
    let source_id = named(&["id"]).map_or_else(
        || format!("source-{}", hash(text(source, "url"))),
        str::to_owned,
    );
    let lineage = named(&["lineage", "id", "url"]).unwrap_or_default();
    let subject = parse_vers(text(row, "subjectVers"))?;
    let subject_text = format_vers(&subject)?;
    let requirements = list(row, "requires")
        .iter()
        .map(|requirement| {
            let range = parse_vers(text(requirement, "vers"))?;
            Ok(Requirement {
                purl: text(requirement, "purl").to_owned(),
                text: format_vers(&range)?,
                range,
            })
        })
        .collect::<Result<Vec<_>, EbbError>>()?;
    let kind = text(row, "kind");
    let identity = purl_identity(text(row, "subject"))?;
    let id = match row["id"].as_str() {
        Some(id) => id.to_owned(),
        None => {
            let revision = match row["revision"].as_str() {
                Some(revision) => revision.to_owned(),
                None => {
                    let mut pairs: Vec<(&str, &str)> = requirements
                        .iter()
                        .map(|r| (r.purl.as_str(), r.text.as_str()))
                        .collect();
                    // JavaScript's default sort compares each pair as `purl,text`.
                    pairs.sort_by(|a, b| {
                        js_cmp(&format!("{},{}", a.0, a.1), &format!("{},{}", b.0, b.1))
                    });
                    let content = json!({
                        "subject": identity,
                        "subjectVers": subject_text,
                        "kind": row["kind"],
                        "scope": scope,
                        "requires": pairs,
                        "source": [source_text, source["url"], source["title"], source["accessedAt"]],
                        "note": or_null(row, "note"),
                        "effectiveFrom": or_null(row, "effectiveFrom"),
                        "effectiveTo": or_null(row, "effectiveTo"),
                        "effectiveAt": or_null(row, "effectiveAt"),
                        "observedAt": or_null(row, "observedAt"),
                        "revision": or_null(row, "revision"),
                        "supersedes": or_null(row, "supersedes"),
                        "withdrawn": row.get("withdrawn").cloned().unwrap_or(false.into()),
                    });
                    hash(&content.to_string())
                }
            };
            format!("{source_id}:{revision}")
        }
    };
    let joined = sorted(
        requirements
            .iter()
            .map(|r| format!("{}={}", r.purl, r.text))
            .collect(),
    )
    .join("&");
    let group = [identity.as_str(), &subject_text, kind, scope, &joined].join("|");
    let observed_at = row["observedAt"]
        .as_str()
        .or_else(|| source["accessedAt"].as_str())
        .unwrap_or_default();
    Ok(Compiled {
        row: Arc::new(row.clone()),
        identity,
        subject,
        subject_text,
        requirements,
        scope: scope.to_owned(),
        kind: kind.to_owned(),
        source_id,
        lineage: lineage.to_owned(),
        id,
        group,
        observed_at: observed_at.to_owned(),
    })
}

fn compile_tables(tables: &[Value]) -> Result<Vec<Compiled>, EbbError> {
    tables
        .iter()
        .flat_map(|table| list(table, "rows"))
        .map(compile_row)
        .collect()
}

fn sorted_compiled(mut rows: Vec<&Compiled>) -> Vec<&Compiled> {
    rows.sort_by(|a, b| {
        js_cmp(&a.id, &b.id)
            .then_with(|| js_cmp(&a.group, &b.group))
            .then_with(|| js_cmp(&a.source_id, &b.source_id))
            .then_with(|| js_cmp(&a.lineage, &b.lineage))
    });
    rows
}

fn sort_decisions(mut decisions: Vec<Value>) -> Vec<Value> {
    decisions.sort_by(|a, b| {
        ["id", "disposition", "sourceId"]
            .iter()
            .map(|key| js_cmp(text(a, key), text(b, key)))
            .find(|order| order.is_ne())
            .unwrap_or(std::cmp::Ordering::Equal)
    });
    decisions
}

fn source_ids(decisions: Vec<Value>) -> Vec<Value> {
    sort_decisions(decisions)
        .into_iter()
        .map(|mut decision| decision["sourceId"].take())
        .collect()
}

/// The evidence resolution and the rows its claim ids name.
type Resolved = (Value, HashMap<String, Arc<Value>>);

fn resolve_compiled(compiled: &[Compiled], query: &Value) -> Result<Resolved, EbbError> {
    let subject = purl_identity(text(query, "subject"))?;
    let runtime = purl_identity(text(query, "runtime"))?;
    let version = text(query, "version");
    let runtime_version = text(query, "runtimeVersion");
    let filters = Filters::of(query);
    let Filters {
        evidence,
        scope,
        as_of,
        observed_at,
    } = filters;
    for (name, day) in [("asOf", as_of), ("observedAt", observed_at)] {
        if let Some(day) = day.filter(|day| !is_date_shaped(day)) {
            return Err(invalid_date(format!("Invalid {name} date \"{day}\".")));
        }
    }
    let relevant = sorted_compiled(
        compiled
            .iter()
            .filter(|entry| {
                entry.identity == subject
                    && (scope == "*" || entry.scope == scope)
                    && entry.of(&runtime).next().is_some()
            })
            .collect(),
    );
    let rows: HashMap<String, Arc<Value>> = relevant
        .iter()
        .map(|entry| (entry.id.clone(), entry.row.clone()))
        .collect();

    let decide = |entry: &Compiled, disposition: &str, reason: String, supports: Option<bool>| {
        let range: Vec<String> = entry.of(&runtime).map(|r| r.text.clone()).collect();
        let effective = |key: &str| {
            entry
                .row
                .get(key)
                .filter(|day| !day.is_null())
                .or_else(|| entry.row.get("effectiveAt"))
                .cloned()
                .unwrap_or(Value::Null)
        };
        json!({
            "id": entry.id,
            "group": entry.group,
            "sourceId": entry.source_id,
            "sourceLineage": entry.lineage,
            "kind": entry.kind,
            "subject": entry.identity,
            "subjectVers": entry.subject_text,
            "scope": entry.scope,
            "runtime": runtime,
            "runtimeVers": sorted(range).join("&"),
            "observedAt": entry.observed_at,
            "effectiveFrom": effective("effectiveFrom"),
            "effectiveTo": effective("effectiveTo"),
            "revision": or_null(&entry.row, "revision"),
            "supersedes": or_null(&entry.row, "supersedes"),
            "supports": supports,
            "disposition": disposition,
            "reason": reason,
        })
    };
    let mut decisions: IndexMap<&str, Value> = IndexMap::new();

    // Supersession applies only inside one source lineage. A cross-lineage reference is rejected.
    let mut superseded_by: HashMap<&str, &str> = HashMap::new();
    for entry in &relevant {
        let Some(reference) = entry.row["supersedes"].as_str() else {
            continue;
        };
        let refers = |target: &&&Compiled| {
            target.id != entry.id
                && (target.id == reference
                    || target.row["revision"] == reference
                    || target.source_id == reference)
        };
        let same: Vec<&&Compiled> = relevant
            .iter()
            .filter(|target| refers(target) && target.lineage == entry.lineage)
            .collect();
        if !same.is_empty() {
            for target in same {
                superseded_by.insert(&target.id, &entry.id);
            }
        } else if relevant
            .iter()
            .any(|target| refers(&target) && target.lineage != entry.lineage)
        {
            let reason = format!("supersession of {reference} crosses source lineage");
            decisions.insert(&entry.id, decide(entry, "rejected", reason, None));
        }
    }

    let mut active: Vec<&Compiled> = Vec::new();
    for &entry in &relevant {
        if decisions.contains_key(entry.id.as_str()) {
            continue;
        }
        let supports = Some(entry.all_match(&runtime, runtime_version)?);
        let dropped = if entry.withdrawn() {
            Some(("withdrawn", "claim was withdrawn".to_owned()))
        } else if !matches(&entry.subject, version)? {
            let reason = "subject range does not cover the queried version";
            Some(("out-of-range", reason.to_owned()))
        } else if !entry.effective_at(as_of) {
            let reason = "claim is not effective on the queried day";
            Some(("not-effective", reason.to_owned()))
        } else if observed_at.is_some_and(|day| js_cmp(&entry.observed_at, day).is_gt()) {
            let reason = "claim was not observed by the queried day";
            Some(("unobserved", reason.to_owned()))
        } else if let Some(by) = superseded_by.get(entry.id.as_str()) {
            Some(("superseded", format!("superseded by {by}")))
        } else if evidence != "all" && entry.kind != evidence {
            let reason = format!(
                "{} evidence was filtered out by the {evidence} query",
                entry.kind
            );
            Some(("filtered", reason))
        } else {
            None
        };
        match dropped {
            Some((disposition, reason)) => {
                decisions.insert(&entry.id, decide(entry, disposition, reason, supports));
            }
            None => active.push(entry),
        }
    }

    let mut candidates = active.clone();
    if evidence == "all" && active.iter().any(|entry| entry.kind == "documented") {
        candidates.retain(|entry| entry.kind == "documented");
        for &entry in active.iter().filter(|entry| entry.kind == "declared") {
            let supports = Some(entry.all_match(&runtime, runtime_version)?);
            let reason = "documented evidence takes precedence".to_owned();
            decisions.insert(&entry.id, decide(entry, "rejected", reason, supports));
        }
    }

    let normalized = json!({
        "subject": subject,
        "version": version,
        "runtime": runtime,
        "runtimeVersion": runtime_version,
        "evidence": evidence,
        "scope": scope,
        "asOf": as_of,
        "observedAt": observed_at,
    });
    #[derive(Default)]
    struct Outcome {
        source_ids: Vec<Value>,
        supporting: Vec<Value>,
        opposing: Vec<Value>,
        accepted: Vec<Value>,
        rejected: Vec<Value>,
        unresolved: Vec<Value>,
    }
    let resolution = |status: &str, reason: String, outcome: Outcome| {
        json!({
            "schemaVersion": "ebb.evidence-resolution.v1",
            "query": normalized,
            "status": status,
            "reason": reason,
            "sourceIds": outcome.source_ids,
            "supporting": outcome.supporting,
            "opposing": outcome.opposing,
            "accepted": outcome.accepted,
            "rejected": outcome.rejected,
            "unresolved": outcome.unresolved,
        })
    };
    let others = |decisions: &IndexMap<&str, Value>, skip: &[&str]| {
        let kept = decisions
            .values()
            .filter(|d| !skip.contains(&text(d, "disposition")))
            .cloned()
            .collect();
        sort_decisions(kept)
    };

    // Explicit documented queries compare stable runtime releases only.
    if evidence == "documented" && !is_stable_runtime(&runtime, runtime_version) {
        let reason = "prerelease runtime versions have no stable documented support";
        for entry in &candidates {
            decisions.insert(
                &entry.id,
                decide(entry, "filtered", reason.to_owned(), None),
            );
        }
        let outcome = Outcome {
            rejected: others(&decisions, &["accepted"]),
            ..Outcome::default()
        };
        return Ok((resolution("unknown", reason.to_owned(), outcome), rows));
    }

    let top = candidates
        .iter()
        .map(|entry| entry.specificity())
        .max()
        .unwrap_or(0);
    let mut primary = Vec::new();
    for &entry in &candidates {
        if entry.specificity() == top {
            primary.push((entry, entry.all_match(&runtime, runtime_version)?));
        } else {
            let supports = Some(entry.all_match(&runtime, runtime_version)?);
            let reason = "less specific evidence than the preferred primary claim".to_owned();
            decisions.insert(&entry.id, decide(entry, "rejected", reason, supports));
        }
    }
    if primary.is_empty() {
        let reason = match evidence {
            "documented" => "no applicable documented evidence; installability metadata does not establish documented support".to_owned(),
            "all" => "no applicable documented or declared evidence".to_owned(),
            other => format!("no applicable {other} evidence"),
        };
        let outcome = Outcome {
            rejected: others(&decisions, &["accepted"]),
            ..Outcome::default()
        };
        return Ok((resolution("unknown", reason, outcome), rows));
    }

    let supporting = primary.iter().filter(|(_, supports)| *supports).count();
    if supporting > 0 && supporting < primary.len() {
        let mut unresolved = Vec::new();
        for &(entry, supports) in &primary {
            let against: Vec<&str> = primary
                .iter()
                .filter(|(other, _)| other.id != entry.id)
                .map(|(other, _)| other.id.as_str())
                .collect();
            let reason = format!(
                "equally authoritative {} evidence conflicts with {}",
                entry.kind,
                against.join(", ")
            );
            let decision = decide(entry, "unresolved", reason, Some(supports));
            decisions.insert(&entry.id, decision.clone());
            unresolved.push(decision);
        }
        let side = |wanted: bool| {
            let found = primary
                .iter()
                .filter(|(_, supports)| *supports == wanted)
                .filter_map(|(entry, _)| decisions.get(entry.id.as_str()).cloned())
                .collect();
            source_ids(found)
        };
        let reason = format!(
            "equally authoritative {} evidence conflicts",
            primary[0].0.kind
        );
        let outcome = Outcome {
            supporting: side(true),
            opposing: side(false),
            rejected: others(&decisions, &["accepted", "unresolved"]),
            unresolved: sort_decisions(unresolved),
            ..Outcome::default()
        };
        return Ok((resolution("unresolved", reason, outcome), rows));
    }

    let mut accepted = Vec::new();
    for &(entry, supports) in &primary {
        let verb = if supports { "supports" } else { "excludes" };
        let reason = format!(
            "{} evidence {verb} the runtime on the queried version",
            entry.kind
        );
        let decision = decide(entry, "accepted", reason, Some(supports));
        decisions.insert(&entry.id, decision.clone());
        accepted.push(decision);
    }
    let status = if supporting > 0 {
        "supported"
    } else {
        "not-supported"
    };
    let verb = if supporting > 0 {
        "supports"
    } else {
        "excludes"
    };
    let reason = format!("{} evidence {verb} the runtime", primary[0].0.kind);
    let ids: IndexSet<&str> = accepted.iter().map(|d| text(d, "sourceId")).collect();
    let ids = sorted(ids.into_iter().map(str::to_owned).collect());
    let side = |wanted: bool| {
        let found = accepted
            .iter()
            .filter(|d| d["supports"] == wanted)
            .cloned()
            .collect();
        source_ids(found)
    };
    let outcome = Outcome {
        source_ids: ids.into_iter().map(Value::from).collect(),
        supporting: side(true),
        opposing: side(false),
        accepted: sort_decisions(accepted.clone()),
        rejected: others(&decisions, &["accepted"]),
        unresolved: Vec::new(),
    };
    Ok((resolution(status, reason, outcome), rows))
}

/// Resolves conflicting evidence of one table, or a list of tables, explaining each source.
pub fn resolve_evidence(tables: &Value, query: &Value) -> Result<Value, EbbError> {
    let tables = match tables {
        Value::Array(tables) => tables.as_slice(),
        table => std::slice::from_ref(table),
    };
    Ok(resolve_compiled(&compile_tables(tables)?, query)?.0)
}

/// Replays archived observations in chronological order against the same query.
pub fn replay_evidence(observations: &[Value], query: &Value) -> Result<Value, EbbError> {
    let mut ordered: Vec<&Value> = observations.iter().collect();
    ordered.sort_by(|a, b| js_cmp(text(a, "observedAt"), text(b, "observedAt")));
    let mut found = Vec::new();
    for observation in ordered {
        let mut replayed = query.clone();
        let observed = &observation["observedAt"];
        if replayed["observedAt"].is_null() {
            replayed["observedAt"] = observed.clone();
        }
        if replayed["asOf"].is_null() {
            replayed["asOf"] = match &observation["asOf"] {
                Value::Null => observed.clone(),
                day => day.clone(),
            };
        }
        let resolution = resolve_evidence(&observation["tables"], &replayed)?;
        found.push(json!({ "observedAt": observed, "resolution": resolution }));
    }
    Ok(json!({ "query": query, "observations": found }))
}

/// A reader backed by an explicit set of compatibility tables. Table order breaks ties.
pub struct CompatibilityReader {
    compiled: Vec<Compiled>,
    /// Keyed by the subject as the row writes it.
    by_subject: HashMap<String, Vec<usize>>,
}

pub fn create_compatibility_reader(tables: &[Value]) -> Result<CompatibilityReader, EbbError> {
    let compiled = compile_tables(tables)?;
    let mut by_subject: HashMap<String, Vec<usize>> = HashMap::new();
    for (index, entry) in compiled.iter().enumerate() {
        let subject = text(&entry.row, "subject").to_owned();
        by_subject.entry(subject).or_default().push(index);
    }
    Ok(CompatibilityReader {
        compiled,
        by_subject,
    })
}

/// `{ status, row }`, or `{ status: "unknown" }`.
fn answer(found: Option<(&str, &Value)>) -> Value {
    match found {
        Some((status, row)) => json!({ "status": status, "row": row }),
        None => json!({ "status": "unknown" }),
    }
}

impl CompatibilityReader {
    fn rows_of<'a>(&'a self, identity: &str) -> impl Iterator<Item = &'a Compiled> {
        self.by_subject
            .get(identity)
            .into_iter()
            .flatten()
            .map(|&index| &self.compiled[index])
    }

    /// Rows whose subject range covers `version`.
    pub fn requirements_of(&self, purl: &str, version: &str) -> Result<Vec<Value>, EbbError> {
        let mut found = Vec::new();
        for entry in self.rows_of(&purl_identity(purl)?) {
            if matches(&entry.subject, version)? {
                found.push(Value::clone(&entry.row));
            }
        }
        Ok(found)
    }

    fn legacy_supports(
        &self,
        purl: &str,
        version: &str,
        runtime_purl: &str,
        runtime_version: &str,
    ) -> Result<Value, EbbError> {
        let runtime = purl_identity(runtime_purl)?;
        let candidates: Vec<&Compiled> = self
            .rows_of(&purl_identity(purl)?)
            .filter(|entry| {
                can_use(&entry.row, &runtime, runtime_version)
                    && entry.of(&runtime).next().is_some()
            })
            .collect();
        let covering = |kind: &str| -> Result<Vec<&Compiled>, EbbError> {
            let mut found = Vec::new();
            for &entry in &candidates {
                if entry.kind == kind && matches(&entry.subject, version)? {
                    found.push(entry);
                }
            }
            Ok(found)
        };
        let mut authoritative = covering("documented")?;
        if authoritative.is_empty() {
            authoritative = covering("declared")?;
        }
        for entry in &authoritative {
            if entry.all_match(&runtime, runtime_version)? {
                return Ok(answer(Some(("supported", &entry.row))));
            }
        }
        Ok(answer(
            authoritative
                .first()
                .map(|entry| ("not-supported", &*entry.row)),
        ))
    }

    /// The lowest subject version the given rows name that `supports` accepts.
    fn first_of(
        &self,
        entries: &[&Compiled],
        supports: impl Fn(&str) -> Result<Value, EbbError>,
    ) -> Result<Value, EbbError> {
        let Some(scheme) = entries.first().map(|entry| entry.subject.scheme.as_str()) else {
            return Ok(answer(None));
        };
        let compare = version_scheme(scheme)?.compare;
        let mut versions: Vec<&str> = entries
            .iter()
            .flat_map(|entry| &entry.subject.constraints)
            .filter(|c| matches!(c.comparator, Comparator::Equal | Comparator::GreaterOrEqual))
            .map(|c| c.version.as_str())
            .collect::<IndexSet<_>>()
            .into_iter()
            .collect();
        js_sort(&mut versions, |a, b| compare(a, b))?;
        for version in versions {
            let mut found = supports(version)?;
            if found["status"] != "supported" {
                continue;
            }
            let mut result = json!({
                "status": "supported",
                "row": found["row"].take(),
                "version": version,
            });
            if let Some(resolution) = found.get_mut("resolution") {
                result["resolution"] = resolution.take();
            }
            return Ok(result);
        }
        Ok(answer(None))
    }

    /// `supports(purl, version, runtimePurl, runtimeVersion, options?)`.
    pub fn supports(
        &self,
        purl: &str,
        version: &str,
        runtime_purl: &str,
        runtime_version: &str,
        options: Option<&Value>,
    ) -> Result<Value, EbbError> {
        let Some(options) = options else {
            return self.legacy_supports(purl, version, runtime_purl, runtime_version);
        };
        let mut query = options.clone();
        if !query.is_object() {
            query = Value::Object(Map::new());
        }
        query["subject"] = purl.into();
        query["version"] = version.into();
        query["runtime"] = runtime_purl.into();
        query["runtimeVersion"] = runtime_version.into();
        let (resolution, rows) = resolve_compiled(&self.compiled, &query)?;
        let status = text(&resolution, "status");
        let row = rows.get(text(&resolution["accepted"][0], "id"));
        let mut found = match row {
            Some(row) if status == "supported" || status == "not-supported" => {
                answer(Some((status, row)))
            }
            _ => answer(None),
        };
        found["resolution"] = resolution;
        Ok(found)
    }

    /// The joint queries: GPU, Kubernetes, database driver and framework, told apart by their keys.
    pub fn supports_query(&self, query: &Value) -> Result<Value, EbbError> {
        let has = |key: &str| query.get(key).is_some();
        if has("os") && has("subject") {
            return gpu::supports(&self.compiled, query);
        }
        if has("apiServers") {
            return kubernetes::supports(&self.compiled, query);
        }
        let identity = |purl: &str| purl_identity(purl);
        let database = has("runtime") || has("server") || has("extraAxes") || {
            let subject = identity(text(query, "subject"))?;
            subject.starts_with("pkg:maven/")
                || self
                    .rows_of(&subject)
                    .any(|entry| entry.id.starts_with("database-driver-compatibility."))
        };
        let entries: Vec<&Compiled> = self.rows_of(&identity(text(query, "subject"))?).collect();
        if database {
            joint::database_driver(&entries, query)
        } else {
            joint::javascript(&entries, query)
        }
    }

    /// The first release the tables explicitly support.
    pub fn first_supporting(
        &self,
        purl: &str,
        runtime_purl: &str,
        runtime_version: &str,
        options: Option<&Value>,
    ) -> Result<Value, EbbError> {
        let runtime = purl_identity(runtime_purl)?;
        let null = Value::Null;
        let filters = Filters::of(options.unwrap_or(&null));
        let mut entries = Vec::new();
        for entry in self.rows_of(&purl_identity(purl)?) {
            if options.is_some()
                && ((filters.scope != "*" && entry.scope != filters.scope)
                    || (filters.evidence != "all" && entry.kind != filters.evidence)
                    || (filters.evidence == "documented"
                        && !is_stable_runtime(&runtime, runtime_version)))
            {
                continue;
            }
            if can_use(&entry.row, &runtime, runtime_version)
                && entry.of(&runtime).next().is_some()
                && entry.all_match(&runtime, runtime_version)?
            {
                entries.push(entry);
            }
        }
        self.first_of(&entries, |version| {
            self.supports(purl, version, &runtime, runtime_version, options)
        })
    }

    /// Explains a compatibility decision.
    pub fn resolve(&self, query: &Value) -> Result<Value, EbbError> {
        Ok(resolve_compiled(&self.compiled, query)?.0)
    }
}

/// The compatibility tables shipped with the crate, sorted by file name.
pub fn bundled_compatibility_tables() -> Result<&'static [Value], EbbError> {
    static TABLES: LazyLock<Result<Vec<Value>, String>> = LazyLock::new(|| {
        BUNDLED
            .iter()
            .map(|(name, text)| {
                serde_json::from_str(text).map_err(|error| format!("{name}: {error}"))
            })
            .collect()
    });
    TABLES
        .as_deref()
        .map_err(|message| EbbError::plain(EbbErrorCode::Internal, message.clone()))
}

fn bundled() -> Result<&'static CompatibilityReader, EbbError> {
    static READER: LazyLock<Result<CompatibilityReader, EbbError>> =
        LazyLock::new(|| create_compatibility_reader(bundled_compatibility_tables()?));
    READER.as_ref().map_err(Clone::clone)
}

/// Matching rows of the bundled tables, documented and declared.
pub fn requirements_of(purl: &str, version: &str) -> Result<Vec<Value>, EbbError> {
    bundled()?.requirements_of(purl, version)
}

/// One runtime against the bundled tables.
pub fn supports(
    purl: &str,
    version: &str,
    runtime_purl: &str,
    runtime_version: &str,
    options: Option<&Value>,
) -> Result<Value, EbbError> {
    bundled()?.supports(purl, version, runtime_purl, runtime_version, options)
}

/// A joint query against the bundled tables.
pub fn supports_query(query: &Value) -> Result<Value, EbbError> {
    bundled()?.supports_query(query)
}

pub fn first_supporting(
    purl: &str,
    runtime_purl: &str,
    runtime_version: &str,
    options: Option<&Value>,
) -> Result<Value, EbbError> {
    bundled()?.first_supporting(purl, runtime_purl, runtime_version, options)
}

/// Declared installation metadata cannot answer this query.
pub fn documented_support(
    purl: &str,
    version: &str,
    runtime_purl: &str,
    runtime_version: &str,
    options: Option<&Value>,
) -> Result<Value, EbbError> {
    let mut options = options
        .and_then(Value::as_object)
        .cloned()
        .unwrap_or_default();
    options.insert("evidence".into(), "documented".into());
    supports(
        purl,
        version,
        runtime_purl,
        runtime_version,
        Some(&Value::Object(options)),
    )
}

pub fn resolve_bundled_evidence(query: &Value) -> Result<Value, EbbError> {
    bundled()?.resolve(query)
}

/// Whether `day` is a real `YYYY-MM-DD` day.
fn is_calendar_date(day: &str) -> bool {
    is_date_shaped(day) && parse_day(day).is_some()
}
