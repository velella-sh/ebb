//! Ported from `src/check-core.ts`. Answers are `Value`s built with the key order TypeScript writes.
//!
//! `CheckError` is an [`EbbError`] with the `internal` code and no documentation link.

use std::collections::{HashMap, HashSet};
use std::sync::{Arc, LazyLock, Mutex, MutexGuard, OnceLock, PoisonError};

use indexmap::IndexMap;
use serde_json::{Map, Value, json};

use crate::consequences::evaluate_rule_consequences;
use crate::cpe::{Cpe, is_cpe_input, resolve_cpe};
use crate::data::bundled_data::bundled_text;
use crate::data::load::{
    BUNDLED_ECOSYSTEMS, Ecosystem, get_data_loader, get_data_loader_version, load_ecosystem,
    load_support_context_data, rule_ecosystems,
};
use crate::data::verdict_data::internal;
use crate::data_update::runtime_support::check_runtime_support;
use crate::data_update::unmaintained::check_unmaintained;
use crate::data_update::unpatched::unpatched_after_eol;
use crate::errors::{EbbError, EbbErrorCode};
use crate::line_states::{ReleaseLineState, check_line_state};
use crate::product_name::{
    ProductRecord, ProductRule, group_products, product_version_scope_count, rank_products_for_name,
};
use crate::purl::{js_cmp, normalize_purl, parse_purl, purl_identity};
use crate::purl_alias::registered_rule_alias;
use crate::registry::{
    LIFECYCLE_EVENT_PRECEDENCE, component_scoped, deadline_for_version, is_component_rule,
};
use crate::result::days_left;
use crate::rule_match::{Cell, Rule, range_cells, rule_matches_version, rule_version_text};
use crate::support_context::{
    ResolveSupportContextInput, normalize_support_context, resolve_support_context,
};
use crate::support_statement::{SupportStatement, judge_statement, support_statement};
use crate::types::registry::LifecycleEvent;
use crate::types::result::RESULT_SCHEMA_VERSION;
use crate::vers::errors::vers_error;
use crate::vers::{parse_vers_lenient, validate_vers_versions, version_scheme};

pub use crate::rule_match::normalize_version_input;

/// TypeScript's `CheckError`.
pub(crate) fn check_error(message: String) -> EbbError {
    EbbError::plain(EbbErrorCode::Internal, message)
}

pub(crate) fn lock<T>(mutex: &Mutex<T>) -> MutexGuard<'_, T> {
    mutex.lock().unwrap_or_else(PoisonError::into_inner)
}

/// Adds the key when there is a value, as TypeScript's conditional spreads do.
pub(crate) fn put(map: &mut Map<String, Value>, key: &str, value: Option<impl Into<Value>>) {
    if let Some(value) = value {
        map.insert(key.to_owned(), value.into());
    }
}

/// Options for one check. TypeScript's positional day is `as_of`.
#[derive(Clone, Copy, Debug, Default)]
pub struct CheckOptions<'a> {
    pub as_of: Option<&'a str>,
    /// The explicit support context, as the caller wrote it.
    pub context: Option<&'a Value>,
    pub line_states: Option<&'a [ReleaseLineState]>,
}

impl<'a> CheckOptions<'a> {
    pub fn on(as_of: Option<&'a str>) -> Self {
        Self {
            as_of,
            ..Self::default()
        }
    }
}

/// The snapshot identity of the active data, and its cache key.
pub fn support_context_snapshot() -> Result<(Value, String), EbbError> {
    let loader = get_data_loader()?;
    let (source, version, digest) = match loader.snapshot() {
        Some((source, version, digest)) => (source, Some(version), digest),
        None => ("custom".to_owned(), None, None),
    };
    let text = |value: &Option<String>| value.clone().unwrap_or_else(|| "null".to_owned());
    let key = format!(
        "{}|{source}|{}|{}",
        get_data_loader_version(),
        text(&version),
        text(&digest)
    );
    Ok((
        json!({ "source": source, "version": version, "contentDigest": digest }),
        key,
    ))
}

pub fn support_context_identity(
    purl_or_name: &str,
    cpe: Option<&Cpe>,
) -> Result<Option<String>, EbbError> {
    let of = |purl: &str| purl_identity(&normalize_purl(purl)?);
    if let Some(cpe) = cpe {
        return cpe.purl.as_deref().map(of).transpose();
    }
    if purl_or_name.to_lowercase().starts_with("pkg:") {
        return of(purl_or_name).map(Some);
    }
    Ok(resolve_product_name(purl_or_name)
        .and_then(|purl| of(&purl))
        .ok())
}

/// The claims and fixes of every registry that may speak about `identity`.
fn support_context_data(identity: &str) -> Result<(Vec<Value>, Vec<Value>), EbbError> {
    let mut claims = Vec::new();
    let mut fixes = Vec::new();
    for ecosystem in rule_ecosystems(identity, registered_rule_alias(identity))? {
        let Some(data) = load_support_context_data(&ecosystem)? else {
            continue;
        };
        claims.extend(data["claims"].as_array().into_iter().flatten().cloned());
        fixes.extend(data["fixes"].as_array().into_iter().flatten().cloned());
    }
    Ok((claims, fixes))
}

/// Only resolve an embedded version when no explicit version was supplied.
pub fn version_for_check(
    purl_or_name: &str,
    version: Option<&str>,
) -> Result<Option<String>, EbbError> {
    if version.is_some() || !purl_or_name.to_lowercase().starts_with("pkg:") {
        return Ok(version.map(str::to_owned));
    }
    Ok(parse_purl(&normalize_purl(purl_or_name)?)?.version)
}

/// An indexed rule. A bundled one is built the first time a lookup picks it.
struct Entry {
    purl: String,
    ecosystem: String,
    vers: String,
    component: bool,
    /// The registry and byte span of a rule that is not built yet.
    source: Option<(Arc<str>, (usize, usize))>,
    rule: OnceLock<Arc<Rule>>,
}

impl ProductRule for Arc<Entry> {
    fn purl(&self) -> &str {
        &self.purl
    }
    fn ecosystem(&self) -> &str {
        &self.ecosystem
    }
    fn vers(&self) -> &str {
        &self.vers
    }
}

#[derive(Default)]
struct Index {
    /// The loader version the index was built from.
    version: Option<u64>,
    rules: IndexMap<String, Vec<Arc<Entry>>>,
    all_rules: IndexMap<String, Vec<Arc<Entry>>>,
    unmaintained: HashMap<String, Vec<Value>>,
    runtime: HashMap<String, Value>,
    loaded: HashSet<String>,
    all: Vec<Arc<Entry>>,
    catalog: Option<Arc<Vec<ProductRecord<Arc<Entry>>>>>,
    /// The bundled registry texts that rules have been built from.
    texts: HashMap<Arc<str>, String>,
}

impl Index {
    fn add_rows(&mut self, runtime: &[Value], unmaintained: &[Value]) {
        for row in runtime {
            let purl = row["purl"].as_str().unwrap_or_default().to_owned();
            self.runtime.insert(purl, row.clone());
        }
        for row in unmaintained {
            let purl = row["purl"].as_str().unwrap_or_default().to_owned();
            let evidence = row["evidence"].as_array().into_iter().flatten().cloned();
            self.unmaintained.entry(purl).or_default().extend(evidence);
        }
    }

    fn add(&mut self, entry: Entry, runtime: Option<&Value>) -> Result<(), EbbError> {
        let identity = purl_identity(&entry.purl)?;
        if let Some(runtime) = runtime {
            self.runtime.insert(identity.clone(), runtime.clone());
        }
        let entry = Arc::new(entry);
        if entry.component {
            self.rules
                .entry(identity.clone())
                .or_default()
                .push(entry.clone());
        }
        self.all_rules
            .entry(identity)
            .or_default()
            .push(entry.clone());
        self.all.push(entry);
        Ok(())
    }

    fn build(&mut self, entry: &Entry) -> Result<Arc<Rule>, EbbError> {
        if let Some(rule) = entry.rule.get() {
            return Ok(rule.clone());
        }
        let (ecosystem, (start, length)) = entry.source.as_ref().expect("a rule or its source");
        let missing = || check_error(format!("No bundled {ecosystem} rule at byte {start}."));
        if !self.texts.contains_key(ecosystem) {
            let text = bundled_text(&format!("registry/{ecosystem}.json")).ok_or_else(missing)?;
            self.texts.insert(ecosystem.clone(), text);
        }
        let json = self.texts[ecosystem]
            .get(*start..start + length)
            .ok_or_else(missing)?;
        let rule = Rule::from_value(&serde_json::from_str(json).map_err(internal)?)?;
        Ok(entry.rule.get_or_init(|| rule).clone())
    }

    fn build_all(&mut self, entries: &[Arc<Entry>]) -> Result<Vec<Arc<Rule>>, EbbError> {
        entries.iter().map(|entry| self.build(entry)).collect()
    }
}

static INDEX: LazyLock<Mutex<Index>> = LazyLock::new(Mutex::default);

/// The rules of one loaded registry, paired with their JSON.
pub(crate) fn ecosystem_rules(loaded: &Ecosystem) -> Vec<Arc<Rule>> {
    loaded
        .rules
        .iter()
        .enumerate()
        .map(|(index, rule)| Rule::new(rule.clone(), loaded.document["rules"][index].clone()))
        .collect()
}

/// Loads the ecosystems that are not indexed yet.
fn ensure_ecosystems_loaded<I>(ecosystems: I) -> Result<MutexGuard<'static, Index>, EbbError>
where
    I: IntoIterator,
    I::Item: AsRef<str>,
{
    let mut index = lock(&INDEX);
    let version = get_data_loader_version();
    if index.version != Some(version) {
        *index = Index {
            version: Some(version),
            ..Index::default()
        };
    }
    for ecosystem in ecosystems {
        let ecosystem = ecosystem.as_ref();
        if index.loaded.contains(ecosystem) {
            continue;
        }
        if let Some(packed) = get_data_loader()?.verdict_rules(ecosystem) {
            let packed = packed?;
            index.add_rows(&packed.runtime_support, &packed.unmaintained);
            let name: Arc<str> = ecosystem.into();
            for rule in packed.rules {
                let component = component_scoped(
                    &rule.purl,
                    rule.usage_scope.as_deref(),
                    rule.x_usage.as_ref(),
                    rule.usage.as_deref(),
                );
                let entry = Entry {
                    purl: rule.purl,
                    ecosystem: rule.ecosystem,
                    vers: rule.vers,
                    component,
                    source: Some((name.clone(), rule.span)),
                    rule: OnceLock::new(),
                };
                index.add(entry, rule.runtime_support.as_ref())?;
            }
        } else {
            let loaded = load_ecosystem(ecosystem)?;
            index.add_rows(&loaded.runtime_support, &loaded.unmaintained);
            for rule in ecosystem_rules(&loaded) {
                let entry = Entry {
                    purl: rule.purl.clone(),
                    ecosystem: rule.ecosystem.clone(),
                    vers: rule.vers.clone(),
                    component: is_component_rule(&rule),
                    source: None,
                    rule: OnceLock::from(rule.clone()),
                };
                index.add(entry, rule.runtime_support.as_ref())?;
            }
        }
        index.loaded.insert(ecosystem.to_owned());
        index.catalog = None;
    }
    Ok(index)
}

/// Active component rules indexed by canonical package identity.
pub fn rules_index() -> Result<IndexMap<String, Vec<Arc<Rule>>>, EbbError> {
    let mut index = ensure_ecosystems_loaded(BUNDLED_ECOSYSTEMS)?;
    let rules = index.rules.clone();
    rules
        .into_iter()
        .map(|(identity, entries)| Ok((identity, index.build_all(&entries)?)))
        .collect()
}

/// Every rule registered for a canonical identity, including symbol-level rules.
pub fn resolve_all_rules_for_identity(identity: &str) -> Result<Vec<Arc<Rule>>, EbbError> {
    let alias = registered_rule_alias(identity);
    let mut index = ensure_ecosystems_loaded(rule_ecosystems(identity, alias)?)?;
    let entries = index
        .all_rules
        .get(identity)
        .or_else(|| index.all_rules.get(alias.unwrap_or(identity)))
        .cloned()
        .unwrap_or_default();
    index.build_all(&entries)
}

/// Map a bare product name to its purl with lookup's alias table and ranking.
fn resolve_product_name(name: &str) -> Result<String, EbbError> {
    let catalog = {
        let mut index = ensure_ecosystems_loaded(BUNDLED_ECOSYSTEMS)?;
        match &index.catalog {
            Some(catalog) => catalog.clone(),
            None => {
                let catalog = Arc::new(group_products(index.all.iter().cloned())?);
                index.catalog = Some(catalog.clone());
                catalog
            }
        }
    };
    let ranked = rank_products_for_name(name, &catalog);
    let Some(widest) = ranked.first() else {
        return Err(check_error(format!("Unknown product \"{name}\".")));
    };
    if ranked.len() == 1
        || product_version_scope_count(widest) > product_version_scope_count(ranked[1])
    {
        return Ok(widest.purl.clone());
    }
    let matches: Vec<String> = ranked
        .iter()
        .map(|product| format!("\"{}\"", product.purl))
        .collect();
    Err(check_error(format!(
        "Ambiguous product name \"{name}\". Matches: {}.",
        matches.join(", ")
    )))
}

/// Every component rule that could apply to `purl_or_name`, before version matching.
pub fn resolve_candidate_rules(purl_or_name: &str) -> Result<Vec<Arc<Rule>>, EbbError> {
    Ok(check_candidates(purl_or_name)?.rules)
}

/// Lookup common to direct and aliased results.
#[derive(Default)]
pub struct Candidates {
    pub rules: Vec<Arc<Rule>>,
    pub matched_via: Option<&'static str>,
    pub evidence: Vec<Value>,
    pub runtime: Option<Value>,
    pub statement: Option<&'static SupportStatement>,
}

pub fn check_candidates(purl_or_name: &str) -> Result<Candidates, EbbError> {
    let cpe = is_cpe_input(purl_or_name).then(|| resolve_cpe(purl_or_name));
    verdict_candidates(purl_or_name, cpe.as_ref())
}

fn verdict_candidates(purl_or_name: &str, cpe: Option<&Cpe>) -> Result<Candidates, EbbError> {
    if let Some(cpe) = cpe {
        return match &cpe.purl {
            Some(purl) => Ok(Candidates {
                matched_via: Some("alias"),
                ..check_candidates(purl)?
            }),
            None => Ok(Candidates::default()),
        };
    }
    let (identity, mut index, alias) = if purl_or_name.to_lowercase().starts_with("pkg:") {
        // User-typed PURLs may need recommended remediation (e.g. mixed-case qualifier keys).
        let identity = purl_identity(&normalize_purl(purl_or_name)?)?;
        let alias = registered_rule_alias(&identity);
        let index = ensure_ecosystems_loaded(rule_ecosystems(&identity, alias)?)?;
        let alias = alias
            .filter(|_| {
                !index.rules.contains_key(&identity) && !index.all_rules.contains_key(&identity)
            })
            .map(str::to_owned);
        (identity, index, alias)
    } else {
        let identity = purl_identity(&resolve_product_name(purl_or_name)?)?;
        (identity, ensure_ecosystems_loaded([""; 0])?, None)
    };
    let both = alias.as_deref();
    let rules_of = both.unwrap_or(&identity);
    let entries = index.rules.get(rules_of).cloned().unwrap_or_default();
    Ok(Candidates {
        rules: index.build_all(&entries)?,
        matched_via: both.map(|_| "alias"),
        evidence: index
            .unmaintained
            .get(&identity)
            .or_else(|| index.unmaintained.get(both?))
            .cloned()
            .unwrap_or_default(),
        runtime: index
            .runtime
            .get(&identity)
            .or_else(|| index.runtime.get(both?))
            .cloned(),
        statement: support_statement(&identity).or_else(|| support_statement(both?)),
    })
}

/// Registry events use longer names; the check result keeps the short forms.
pub(crate) fn short_event(event: LifecycleEvent) -> &'static str {
    match event {
        LifecycleEvent::Deprecated => "deprecated",
        LifecycleEvent::EndOfSupport => "unsupported",
        LifecycleEvent::EndOfLife => "end-of-life",
        LifecycleEvent::Removed => "removed",
        LifecycleEvent::ScheduledEndOfLife
        | LifecycleEvent::EndOfActiveSupport
        | LifecycleEvent::EndOfExtendedSupport => "scheduled",
    }
}

fn status_rank(event: &str) -> usize {
    LIFECYCLE_EVENT_PRECEDENCE
        .iter()
        .position(|found| short_event(*found) == event)
        .unwrap_or(usize::MAX)
}

fn finished_line(event: LifecycleEvent) -> bool {
    matches!(
        event,
        LifecycleEvent::EndOfLife
            | LifecycleEvent::EndOfSupport
            | LifecycleEvent::Removed
            | LifecycleEvent::EndOfExtendedSupport
    )
}

/// True when an unmatched version sorts before the lower bound of every finished release line.
pub fn before_oldest_finished_line(
    rules: &[Arc<Rule>],
    version: &str,
    normalized_version: &str,
) -> Result<bool, EbbError> {
    use crate::vers::Comparator::*;
    let mut finished = false;
    for rule in rules {
        if !finished_line(rule.event) {
            continue;
        }
        let range = rule.range()?;
        let first = range.constraints.iter().find(|c| c.comparator != NotEqual);
        let Some(first) =
            first.filter(|c| matches!(c.comparator, Equal | GreaterOrEqual | Greater))
        else {
            return Ok(false);
        };
        if range.all {
            return Ok(false);
        }
        finished = true;
        let order = (version_scheme(&range.scheme)?.compare)(
            rule_version_text(&range.scheme, version, normalized_version),
            &first.version,
        )?;
        if if first.comparator == Greater {
            order > 0
        } else {
            order >= 0
        } {
            return Ok(false);
        }
    }
    Ok(finished)
}

/// Reject empty or whitespace-only input before any range compare.
fn require_version_input(version: &str) -> Result<String, EbbError> {
    let normalised = normalize_version_input(version);
    if normalised.is_empty() {
        return Err(vers_error(format!("Invalid version \"{version}\".")));
    }
    Ok(normalised)
}

/// The release tag of a commit, from the SHA map of the active data.
fn mapped_tag(repo: &str, sha: &str) -> Option<String> {
    type Cached = (u64, Option<Arc<Value>>);
    static SHA_MAP: LazyLock<Mutex<Option<Cached>>> = LazyLock::new(Mutex::default);
    let version = get_data_loader_version();
    let mut cache = lock(&SHA_MAP);
    if cache.as_ref().is_none_or(|(found, _)| *found != version) {
        let map = get_data_loader()
            .and_then(|loader| loader.read("registry/github-actions-shas.json"))
            .ok();
        *cache = Some((version, map));
    }
    let map = cache.as_ref()?.1.as_ref()?;
    map["actions"][repo][sha]
        .as_str()
        .filter(|tag| !tag.is_empty())
        .map(str::to_owned)
}

/// Normalizes `version` and resolves a GitHub commit SHA to a verified release version.
pub fn resolve_version_for_check(purl_or_name: &str, version: &str) -> Result<String, EbbError> {
    let normalised = require_version_input(version)?;
    let is_sha = normalised.len() == 40 && normalised.bytes().all(|b| b.is_ascii_hexdigit());
    if !is_sha || !purl_or_name.to_lowercase().starts_with("pkg:") {
        return Ok(normalised);
    }
    let parsed = parse_purl(&normalize_purl(purl_or_name)?)?;
    let namespace = parsed.namespace.as_deref().unwrap_or_default();
    if (parsed.kind != "github" && parsed.kind != "githubactions")
        || namespace.is_empty()
        || parsed.name.is_empty()
    {
        return Ok(normalised);
    }
    let repo = format!("{namespace}/{}", parsed.name).to_lowercase();
    let Some(tag) = mapped_tag(&repo, &normalised.to_lowercase()) else {
        return Err(vers_error(format!(
            "Commit SHA \"{normalised}\" for \"{repo}\" has no verified release tag mapping."
        )));
    };
    require_version_input(&tag)
}

/// A month-precision lifecycle deadline, when the rule declares one.
pub fn end_of_life_month_from_rule(rule: &Rule) -> Option<String> {
    if let Some(month) = rule.raw["endOfLifeMonth"].as_str() {
        return Some(month.to_owned());
    }
    rule.raw
        .as_object()?
        .iter()
        .filter(|(key, _)| key.starts_with("x-"))
        .find_map(|(_, value)| {
            let month = value["endOfLifeMonth"].as_str()?;
            is_month(month).then(|| month.to_owned())
        })
}

/// `/^\d{4}-\d{2}$/`.
pub(crate) fn is_month(text: &str) -> bool {
    text.len() == 7
        && text.bytes().enumerate().all(|(i, b)| match i {
            4 => b == b'-',
            _ => b.is_ascii_digit(),
        })
}

/// Copies an object the rule writes, or nothing: `if (rule.x) match.x = rule.x`.
pub(crate) fn copy_field(to: &mut Map<String, Value>, rule: &Rule, key: &str) {
    let value = &rule.raw[key];
    let empty = value.is_null() || value.as_array().is_some_and(Vec::is_empty);
    if !empty {
        to.insert(key.to_owned(), value.clone());
    }
}

/// The match of one rule. `matched_via` is written second, as `check` does.
pub(crate) fn to_check_match(
    rule: &Rule,
    date: Option<&str>,
    as_of: Option<&str>,
    matched_via: Option<&str>,
) -> Result<Map<String, Value>, EbbError> {
    let month = end_of_life_month_from_rule(rule);
    let mut found = Map::new();
    found.insert("ruleId".to_owned(), rule.id.clone().into());
    put(&mut found, "matchedVia", matched_via);
    found.insert("event".to_owned(), short_event(rule.event).into());
    found.insert("date".to_owned(), date.into());
    let left = match as_of {
        Some(as_of) => days_left(date, as_of)?,
        None => None,
    };
    found.insert("daysLeft".to_owned(), left.into());
    found.insert("replacement".to_owned(), rule.replacement.clone().into());
    found.insert("sources".to_owned(), rule.raw["sources"].clone());
    found.insert(
        "reviewedAt".to_owned(),
        rule.provenance.reviewed_at.clone().into(),
    );
    found.insert("confidence".to_owned(), rule.confidence().as_str().into());
    if let Some(observation) = unpatched_after_eol(rule, as_of) {
        found.insert("unpatchedAfterEol".to_owned(), json!(observation));
    }
    put(&mut found, "datePrecision", month.map(|_| "month"));
    for key in ["replacements", "noSuccessor", "migration", "requires"] {
        copy_field(&mut found, rule, key);
    }
    put(
        &mut found,
        "consequences",
        evaluate_rule_consequences(&rule.raw, as_of)?,
    );
    Ok(found)
}

pub fn status_from_matches(matches: &[Value]) -> &str {
    matches
        .iter()
        .filter_map(|found| found["event"].as_str())
        .min_by_key(|event| status_rank(event))
        .unwrap_or("ok")
}

/// Most serious event first, then earliest date; undated rules sort last. Equal keys keep input order.
pub fn order_matches(mut matches: Vec<Value>) -> Vec<Value> {
    let rank = |found: &Value| status_rank(found["event"].as_str().unwrap_or_default());
    matches.sort_by(|a, b| {
        rank(a)
            .cmp(&rank(b))
            .then_with(|| match (a["date"].as_str(), b["date"].as_str()) {
                (None, None) => std::cmp::Ordering::Equal,
                (None, _) => std::cmp::Ordering::Greater,
                (_, None) => std::cmp::Ordering::Less,
                (Some(a), Some(b)) => js_cmp(a, b),
            })
    });
    matches
}

/// The deadline of a rule when no version picks a release line.
fn lineless_deadline(rule: &Rule) -> Option<&str> {
    let lines = rule
        .raw
        .get("releaseLineDeadlines")
        .filter(|value| !value.is_null())
        .or_else(|| rule.raw.get("x-release-line-deadlines"));
    match lines {
        Some(Value::Null) | None => rule.deadline.as_deref(),
        Some(_) => None,
    }
}

/// Check only universal component rules when no version can be evaluated.
pub fn check_without_version(
    candidates: &[Arc<Rule>],
    as_of: Option<&str>,
    matched_via: Option<&str>,
    evidence: &[Value],
    runtime: Option<&Value>,
) -> Result<Value, EbbError> {
    let mut universal = Vec::new();
    for rule in candidates {
        if rule.range()?.all {
            universal.push(rule);
        }
    }
    let mut result = Map::new();
    result.insert("version".to_owned(), Value::Null);
    put(&mut result, "asOf", as_of);
    let typed: Vec<_> = universal.iter().map(|rule| &rule.typed).collect();
    result.extend(check_unmaintained(evidence, &typed, as_of));
    result.extend(check_runtime_support(runtime, as_of));
    let mut matches = Vec::new();
    for rule in universal {
        matches.push(Value::Object(to_check_match(
            rule,
            lineless_deadline(rule),
            as_of,
            matched_via,
        )?));
    }
    let matches = order_matches(matches);
    let status = match status_from_matches(&matches) {
        "ok" if candidates.is_empty() => "no-data",
        "ok" => "version-dependent",
        status => status,
    }
    .to_owned();
    let dependent = status == "version-dependent";
    result.insert("status".to_owned(), status.into());
    result.insert("matches".to_owned(), matches.into());
    if dependent {
        let ids: Vec<&str> = candidates.iter().map(|rule| rule.id.as_str()).collect();
        result.insert("candidateRuleIds".to_owned(), json!(ids));
    }
    Ok(result.into())
}

/// Judges a package at `version` against the active lifecycle rules. Offline.
pub fn check(
    purl_or_name: &str,
    version_input: Option<&str>,
    options: &CheckOptions,
) -> Result<Value, EbbError> {
    let as_of = options.as_of;
    // Validate asOf even when no rule matches, so callers never see an unchecked day.
    if let Some(as_of) = as_of {
        days_left(None, as_of)?;
    }
    let (requested, context) = normalize_support_context(purl_or_name, options.context)?;
    let cpe = is_cpe_input(purl_or_name).then(|| resolve_cpe(purl_or_name));
    let found = verdict_candidates(purl_or_name, cpe.as_ref())?;
    let version = match &cpe {
        Some(cpe) => version_input
            .map(str::to_owned)
            .or_else(|| cpe.version.clone()),
        None => version_for_check(purl_or_name, version_input)?,
    };
    let Some(version) = version else {
        return check_without_version(
            &found.rules,
            as_of,
            found.matched_via,
            &found.evidence,
            found.runtime.as_ref(),
        );
    };
    let normalised = resolve_version_for_check(purl_or_name, &version)?;
    let effective = if normalised == normalize_version_input(&version) {
        &version
    } else {
        &normalised
    };
    let mut matching = Vec::new();
    for rule in &found.rules {
        if rule_matches_version(rule, effective, &normalised)? {
            matching.push(rule);
        }
    }
    let extended = matching
        .iter()
        .find(|rule| rule.event == LifecycleEvent::EndOfExtendedSupport)
        .and_then(|rule| rule.deadline.clone());
    let mut matches = Vec::new();
    for rule in &matching {
        let date = deadline_for_version(rule, &normalised);
        matches.push(Value::Object(to_check_match(
            rule,
            date.as_deref(),
            as_of,
            found.matched_via,
        )?));
    }
    let matches = order_matches(matches);
    let mut status = if found.rules.is_empty() {
        "no-data"
    } else {
        status_from_matches(&matches)
    }
    .to_owned();
    let mut reason = None;
    if status == "ok" && before_oldest_finished_line(&found.rules, effective, &normalised)? {
        status = "no-data".to_owned();
        reason = Some("before-oldest-line");
    }
    if let Some(extended) = extended.as_deref().filter(|day| !day.is_empty()) {
        if as_of.is_some_and(|as_of| js_cmp(as_of, extended).is_ge()) {
            status = "end-of-life".to_owned();
        } else if status == "end-of-life" {
            status = "unsupported".to_owned();
        }
    }
    let mut support = None;
    if requested && let Some(identity) = support_context_identity(purl_or_name, cpe.as_ref())? {
        let (snapshot, key) = support_context_snapshot()?;
        let (claims, fixes) = support_context_data(&identity)?;
        support = Some(resolve_support_context(&ResolveSupportContextInput {
            purl: &identity,
            version: &version,
            normalized_version: &normalised,
            as_of,
            context: &context,
            snapshot: &snapshot,
            snapshot_key: &key,
            claims: &claims,
            fixes: &fixes,
        }));
    }
    let mut result = Map::new();
    result.insert("schemaVersion".to_owned(), RESULT_SCHEMA_VERSION.into());
    let typed: Vec<_> = matching.iter().map(|rule| &rule.typed).collect();
    result.extend(check_unmaintained(&found.evidence, &typed, as_of));
    result.extend(check_runtime_support(found.runtime.as_ref(), as_of));
    result.insert("status".to_owned(), status.clone().into());
    result.insert("matches".to_owned(), matches.into());
    result.insert("version".to_owned(), version.clone().into());
    put(&mut result, "asOf", as_of);
    put(&mut result, "extendedSupportUntil", extended);
    put(&mut result, "reason", reason);
    put(
        &mut result,
        "coverage",
        found.rules.is_empty().then_some("none"),
    );
    put(&mut result, "supportContext", support);
    if let Some(rows) = options.line_states {
        let identity = support_context_identity(purl_or_name, cpe.as_ref())?;
        let state = check_line_state(Some(rows), identity.as_deref(), &normalised, as_of);
        put(&mut result, "lineState", state.map(|state| json!(state)));
    }
    if reason.is_none() {
        result.extend(judge_statement(found.statement, &status, &normalised)?);
    }
    Ok(result.into())
}

/// Judges a declared VERS range against the active lifecycle rules.
pub fn check_range(
    purl_or_name: &str,
    range: &str,
    options: &CheckOptions,
) -> Result<Value, EbbError> {
    let as_of = options.as_of;
    if let Some(as_of) = as_of {
        days_left(None, as_of)?;
    }
    let declared = parse_vers_lenient(range)?;
    validate_vers_versions(&declared)?;
    let scheme = version_scheme(&declared.scheme)?;
    let found = check_candidates(purl_or_name)?;
    let mut comparable = Vec::new();
    for rule in &found.rules {
        let compiled = rule.range()?;
        if compiled.all || version_scheme(&compiled.scheme)?.names == scheme.names {
            comparable.push((rule, compiled));
        }
    }
    let listed = found
        .statement
        .and_then(|statement| statement.listed)
        .map(parse_vers_lenient)
        .transpose()?;
    let mut bounds = vec![&declared];
    bounds.extend(comparable.iter().map(|(_, compiled)| *compiled));
    bounds.extend(&listed);
    let cells: Vec<Cell> = range_cells(&declared, &bounds)?;
    let mut reached = vec![false; cells.len()];
    let mut matches = Vec::new();
    for (rule, compiled) in &comparable {
        let mut covered = Vec::new();
        for cell in &cells {
            covered.push(cell.contained(compiled, &declared)?);
        }
        if !covered.contains(&true) {
            continue;
        }
        for (reached, covered) in reached.iter_mut().zip(&covered) {
            *reached |= covered;
        }
        let mut item = to_check_match(rule, lineless_deadline(rule), as_of, found.matched_via)?;
        let overlap = if covered.iter().all(|c| *c) {
            "full"
        } else {
            "partial"
        };
        item.insert("overlap".to_owned(), overlap.into());
        matches.push(Value::Object(item));
    }
    let mut status = "unaffected";
    if !cells.is_empty() && reached.iter().all(|c| *c) {
        status = "affected";
    } else if found.rules.is_empty() || comparable.len() < found.rules.len() {
        // An incomparable rule could cover what the others leave open, so it cannot be ruled out.
        status = "no-data";
    } else if !matches.is_empty() {
        status = "partly-affected";
    } else if found.statement.is_some() {
        // "unaffected" would read as supported, so the statement must name every uncovered version.
        let mut named = listed.is_some();
        if let Some(listed) = &listed {
            for cell in &cells {
                named &= cell.contained(listed, &declared)?;
            }
        }
        if !named {
            status = "no-data";
        }
    }
    let mut result = Map::new();
    result.insert("schemaVersion".to_owned(), RESULT_SCHEMA_VERSION.into());
    result.insert("status".to_owned(), status.into());
    result.insert("range".to_owned(), range.into());
    result.insert("matches".to_owned(), order_matches(matches).into());
    put(&mut result, "asOf", as_of);
    put(
        &mut result,
        "coverage",
        found.rules.is_empty().then_some("none"),
    );
    Ok(result.into())
}
