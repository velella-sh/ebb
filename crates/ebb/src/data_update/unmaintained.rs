//! Ported from `src/data-update/unmaintained.ts`. An observation stays a `Value`, so its keys keep their order.

use indexmap::IndexMap;
use serde_json::{Map, Value};

use crate::purl::js_cmp;
use crate::types::registry::RegistryRule;

/// Days between two `YYYY-MM-DD` days; NaN when either is not one.
pub fn publication_age(last_published_at: &str, observed_at: &str) -> f64 {
    let day = |date| crate::registry::day_number(date).map_or(f64::NAN, |day| day as f64);
    day(observed_at) - day(last_published_at)
}

/// `{ unmaintainedEvidence }` with the newest observation per kind and source, or `{}`.
pub fn visible_unmaintained<'a>(
    observations: impl IntoIterator<Item = &'a Value>,
    as_of: Option<&str>,
) -> Map<String, Value> {
    let observed = |item: &Value| item["observedAt"].as_str().unwrap_or_default().to_owned();
    let mut evidence: IndexMap<String, &Value> = IndexMap::new();
    for item in observations {
        if as_of.is_some_and(|as_of| js_cmp(&observed(item), as_of).is_gt()) {
            continue;
        }
        let key = format!("[{},{}]", item["kind"], item["source"]["url"]);
        match evidence.get_mut(&key) {
            Some(previous) if js_cmp(&observed(previous), &observed(item)).is_lt() => {
                *previous = item;
            }
            Some(_) => {}
            None => {
                evidence.insert(key, item);
            }
        }
    }
    let mut result = Map::new();
    if !evidence.is_empty() {
        let list: Vec<Value> = evidence.into_values().cloned().collect();
        result.insert("unmaintainedEvidence".to_owned(), list.into());
    }
    result
}

/// Merge package-wide observations with signals on matching rules.
pub fn check_unmaintained(
    evidence: &[Value],
    rules: &[&RegistryRule],
    as_of: Option<&str>,
) -> Map<String, Value> {
    let of_rules = rules
        .iter()
        .flat_map(|rule| rule.unmaintained_evidence.iter().flatten());
    visible_unmaintained(evidence.iter().chain(of_rules), as_of)
}
