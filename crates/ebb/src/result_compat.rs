//! Ported from `src/result-compat.ts`: a `lookup` answer as a `check` result.

use std::collections::HashMap;
use std::sync::{Arc, LazyLock, Mutex};

use serde_json::{Map, Value, json};

use crate::check_core::{
    before_oldest_finished_line, check_candidates, copy_field, end_of_life_month_from_rule,
    normalize_version_input, order_matches, put, short_event,
};
use crate::confidence::confidence_of;
use crate::consequences::evaluate_rule_consequences;
use crate::data::load::BUNDLED_ECOSYSTEMS;
use crate::data::loader::DataLoader;
use crate::data_source::get_active_data_sync;
use crate::data_update::runtime_support::check_runtime_support;
use crate::data_update::unmaintained::visible_unmaintained;
use crate::data_update::unpatched::unpatched_after_eol;
use crate::errors::{EbbError, EbbErrorCode};
use crate::lookup::LookupResult;
use crate::purl::{js_cmp, js_trim, normalize_purl, purl_identity};
use crate::purl_alias::generic_rule_alias;
use crate::registry::check_registry_v2;
use crate::result::days_left;
use crate::rule_match::Rule;
use crate::support_statement::judge_statement;
use crate::types::registry::LifecycleEvent;
use crate::types::result::RESULT_SCHEMA_VERSION;

/// Every rule of the active data with its place in registry order.
type Meta = Arc<HashMap<String, (usize, Arc<Rule>)>>;

fn active_rules() -> Result<Meta, EbbError> {
    static CACHE: LazyLock<Mutex<Option<(String, Meta)>>> = LazyLock::new(Mutex::default);
    let data = get_active_data_sync()?;
    let info = &data.info;
    let key = format!("{}|{}|{:?}", info.source, info.version, info.content_digest);
    if let Some((found, meta)) = &*crate::check_core::lock(&CACHE)
        && *found == key
    {
        return Ok(meta.clone());
    }
    let mut map = HashMap::new();
    let mut order = 0;
    for ecosystem in BUNDLED_ECOSYSTEMS {
        let document = data.read(&format!("registry/{ecosystem}.json"))?;
        check_registry_v2(&document)?;
        for raw in document["rules"].as_array().into_iter().flatten() {
            let rule = Rule::from_value(raw)?;
            map.insert(rule.id.clone(), (order, rule));
            order += 1;
        }
    }
    let meta = Arc::new(map);
    *crate::check_core::lock(&CACHE) = Some((key, meta.clone()));
    Ok(meta)
}

fn internal(message: String) -> EbbError {
    EbbError::new(EbbErrorCode::Internal, message)
}

fn matches_generic_alias(query: &str, product: &str) -> Result<bool, EbbError> {
    if !query.to_lowercase().starts_with("pkg:generic/") {
        return Ok(false);
    }
    match normalize_purl(query).and_then(|purl| purl_identity(&purl)) {
        Ok(identity) => Ok(generic_rule_alias(&identity) == Some(product)),
        Err(error) if error.code == EbbErrorCode::InvalidPurl => Ok(false),
        Err(error) => Err(error),
    }
}

/// Maps a `lookup` answer into a `check` result, ordered like `check`.
pub fn from_lookup_product(old: &LookupResult, as_of: Option<&str>) -> Result<Value, EbbError> {
    if let Some(as_of) = as_of {
        days_left(None, as_of)?;
    }
    let version = old.version.as_deref().or(old.query.version.as_deref());
    let Some(version) = version.filter(|v| !js_trim(v).is_empty()) else {
        return Err(internal(
            "Cannot map LookupResult to Result without a non-empty version.".to_owned(),
        ));
    };
    let meta = if old.findings.is_empty() {
        None
    } else {
        Some(active_rules()?)
    };
    let mut entries = Vec::new();
    for finding in &old.findings {
        let Some((order, rule)) = meta.as_ref().and_then(|meta| meta.get(&finding.rule_id)) else {
            return Err(internal(format!(
                "Cannot map finding \"{}\": missing active rule provenance for reviewedAt.",
                finding.rule_id
            )));
        };
        entries.push((*order, finding, rule));
    }
    // Restore registry order on equal (event, date) groups; `lookup` breaks ties alphabetically.
    entries.sort_by_key(|(order, _, _)| *order);

    let aliased = matches_generic_alias(&old.query.name, &old.product.purl)?;
    let mut matches = Vec::new();
    for (_, finding, rule) in &entries {
        let date = finding.deadline.as_deref();
        let left = match as_of {
            Some(as_of) => days_left(date, as_of)?,
            None => None,
        };
        let mut item = Map::new();
        item.insert("ruleId".to_owned(), finding.rule_id.clone().into());
        item.insert("event".to_owned(), short_event(finding.event).into());
        item.insert("date".to_owned(), date.into());
        item.insert("daysLeft".to_owned(), left.into());
        item.insert("replacement".to_owned(), finding.replacement.clone().into());
        item.insert("sources".to_owned(), rule.raw["sources"].clone());
        item.insert(
            "reviewedAt".to_owned(),
            rule.provenance.reviewed_at.clone().into(),
        );
        if let Some(observation) = unpatched_after_eol(rule, None)
            && as_of.is_none_or(|as_of| !js_cmp(as_of, &observation.observed_at).is_lt())
        {
            item.insert("unpatchedAfterEol".to_owned(), json!(observation));
        }
        item.insert(
            "confidence".to_owned(),
            confidence_of(&rule.raw).as_str().into(),
        );
        let month = end_of_life_month_from_rule(rule);
        put(&mut item, "datePrecision", month.map(|_| "month"));
        for key in ["replacements", "noSuccessor", "migration", "requires"] {
            copy_field(&mut item, rule, key);
        }
        put(
            &mut item,
            "consequences",
            evaluate_rule_consequences(&rule.raw, as_of)?,
        );
        put(&mut item, "matchedVia", aliased.then_some("alias"));
        matches.push(Value::Object(item));
    }
    let matches = order_matches(matches);
    let extended = old
        .findings
        .iter()
        .find(|f| f.event == LifecycleEvent::EndOfExtendedSupport)
        .and_then(|f| f.deadline.clone());
    let mut status = matches
        .first()
        .and_then(|found| found["event"].as_str())
        .unwrap_or("ok")
        .to_owned();
    if let Some(extended) = extended.as_deref().filter(|day| !day.is_empty()) {
        if as_of.is_some_and(|as_of| !js_cmp(as_of, extended).is_lt()) {
            status = "end-of-life".to_owned();
        } else if status == "end-of-life" {
            status = "unsupported".to_owned();
        }
    }
    let found = check_candidates(&old.product.purl)?;
    let normalised = normalize_version_input(version);
    let mut reason = None;
    if status == "ok" && before_oldest_finished_line(&found.rules, version, &normalised)? {
        status = "no-data".to_owned();
        reason = Some("before-oldest-line");
    }
    let mut result = Map::new();
    result.insert("schemaVersion".to_owned(), RESULT_SCHEMA_VERSION.into());
    result.extend(check_runtime_support(found.runtime.as_ref(), as_of));
    let observations = found.evidence.iter().chain(
        entries
            .iter()
            .flat_map(|(_, _, rule)| rule.unmaintained_evidence.iter().flatten()),
    );
    result.extend(visible_unmaintained(observations, as_of));
    result.insert("status".to_owned(), status.clone().into());
    result.insert("matches".to_owned(), matches.into());
    result.insert("version".to_owned(), version.into());
    put(&mut result, "asOf", as_of);
    put(&mut result, "extendedSupportUntil", extended);
    put(&mut result, "reason", reason);
    if reason.is_none() {
        result.extend(judge_statement(found.statement, &status, &normalised)?);
    }
    Ok(result.into())
}
