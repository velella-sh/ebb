//! Ported from `src/data-update/unpatched.ts`.

use super::osv_lines::osv_lines;
use crate::purl::js_cmp;
use crate::types::registry::{LifecycleEvent, RegistryRule};
use crate::types::result::{Advisory, UnpatchedAfterEol};

/// Package observations bound only to the exact reviewed rule and support window.
pub fn unpatched_after_eol(rule: &RegistryRule, as_of: Option<&str>) -> Option<UnpatchedAfterEol> {
    if rule.purl != "pkg:generic/golang" || rule.event != LifecycleEvent::EndOfSupport {
        return None;
    }
    let line = osv_lines().iter().find(|row| {
        row.rule_id == rule.id
            && row.vers == rule.vers
            && Some(&row.deadline) == rule.deadline.as_ref()
    })?;
    if as_of.is_some_and(|as_of| !as_of.is_empty() && js_cmp(as_of, &line.observed_at).is_lt()) {
        return None;
    }
    Some(UnpatchedAfterEol {
        count: line.ids.len() as u64,
        observed_at: line.observed_at.clone(),
        source: "Go Vulnerability Database via OSV".to_owned(),
        advisories: line
            .ids
            .iter()
            .map(|id| Advisory {
                id: id.clone(),
                url: format!("https://osv.dev/vulnerability/{id}"),
            })
            .collect(),
    })
}
