//! Ported from `src/rules-for-core.ts`. `RulesForError` is an [`EbbError`] with no documentation link.

use std::sync::Arc;

use crate::check_core::resolve_all_rules_for_identity;
use crate::errors::{EbbError, EbbErrorCode};
use crate::purl::{js_cmp, normalize_purl, purl_identity};
use crate::registry::LIFECYCLE_EVENT_PRECEDENCE;
use crate::rule_match::Rule;
use crate::types::registry::LifecycleEvent;
use crate::vers::{Comparator, js_sort, sign, version_scheme};

/// The version a rule's range starts at.
struct Start<'a> {
    scheme: &'a str,
    version: &'a str,
    inclusive: bool,
}

fn range_start(rule: &Rule) -> Result<Option<Start<'_>>, EbbError> {
    let range = rule.range()?;
    if range.all {
        return Ok(None);
    }
    let first = range
        .constraints
        .iter()
        .find(|c| c.comparator != Comparator::NotEqual);
    Ok(first
        .filter(|c| !matches!(c.comparator, Comparator::Less | Comparator::LessOrEqual))
        .map(|first| Start {
            scheme: &range.scheme,
            version: &first.version,
            inclusive: matches!(
                first.comparator,
                Comparator::Equal | Comparator::GreaterOrEqual
            ),
        }))
}

fn compare(left: &Rule, right: &Rule) -> Result<i32, EbbError> {
    let by_start = match (range_start(left)?, range_start(right)?) {
        (None, None) => 0,
        (None, _) => -1,
        (_, None) => 1,
        (Some(a), Some(b)) => {
            let scheme = version_scheme(a.scheme)?;
            if scheme.names == version_scheme(b.scheme)?.names {
                match (scheme.compare)(a.version, b.version)? {
                    0 => sign(b.inclusive.cmp(&a.inclusive)),
                    order => order,
                }
            } else if js_cmp(a.scheme, b.scheme).is_lt() {
                -1
            } else {
                1
            }
        }
    };
    Ok(if by_start != 0 {
        by_start
    } else {
        sign(js_cmp(&left.id, &right.id))
    })
}

fn invalid_event(event: &str) -> EbbError {
    let names: Vec<&str> = LifecycleEvent::ALL.iter().map(|e| e.as_str()).collect();
    EbbError::plain(
        EbbErrorCode::Internal,
        format!(
            "Unknown lifecycle event \"{event}\". Expected one of: {}.",
            names.join(", ")
        ),
    )
}

/// Every active rule of a component, oldest range start first, optionally of one event.
pub fn rules_for(purl: &str, event: Option<&str>) -> Result<Vec<Arc<Rule>>, EbbError> {
    let identity = purl_identity(&normalize_purl(purl)?)?;
    if let Some(event) = event
        && !LIFECYCLE_EVENT_PRECEDENCE
            .iter()
            .any(|found| found.as_str() == event)
    {
        return Err(invalid_event(event));
    }
    let mut rules = resolve_all_rules_for_identity(&identity)?;
    js_sort(&mut rules, |a, b| compare(a, b))?;
    rules.retain(|rule| event.is_none_or(|event| rule.event.as_str() == event));
    Ok(rules)
}
