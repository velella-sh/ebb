//! Ported from `src/as-of.ts`: lifecycle queries at one fixed UTC day.

use std::collections::HashSet;
use std::sync::Arc;

use serde_json::{Map, Value};

use crate::bundled_rules::bundled_rules;
use crate::check_all_core::check_all_with;
use crate::check_core::{
    Candidates, before_oldest_finished_line, check_candidates, copy_field, normalize_version_input,
    order_matches, put, resolve_version_for_check, short_event, status_from_matches,
};
use crate::consequences::evaluate_rule_consequences;
use crate::data_update::runtime_support::check_runtime_support;
use crate::data_update::unmaintained::check_unmaintained;
use crate::errors::EbbError;
use crate::pick_version::{SupportedVersionsOptions, supported_versions};
use crate::purl::js_cmp;
use crate::registry::{deadline_for_version, is_source_usage_rule, parse_day};
use crate::result::{days_left, invalid_date};
use crate::rule_match::{Rule, rule_matches_version};
use crate::rules_for_core::rules_for;
use crate::sources_of::{SourcesOfOptions, sources_of};
use crate::support_statement::judge_statement;
use crate::types::registry::LifecycleEvent;
use crate::types::result::{CheckAllItem, RESULT_SCHEMA_VERSION};
use crate::upcoming::{UpcomingOptions, upcoming};

const REACHED_SEVERITY: &str = "high";

/// A client that judges everything as of one day.
pub struct AsOfClient {
    date: String,
    /// Caller-supplied rules instead of the active registry.
    rules: Option<Vec<Arc<Rule>>>,
}

/// A rule of a custom list that names the PURL, with or without a version.
fn names(rule: &Rule, purl: &str) -> bool {
    let base = purl.rsplit_once('@').map_or(purl, |(base, _)| base);
    rule.purl == base || purl.starts_with(&format!("{}@", rule.purl))
}

/// Creates a client scoped to `date` (`YYYY-MM-DD` in UTC).
pub fn as_of(date: &str, rules: Option<Vec<Arc<Rule>>>) -> Result<AsOfClient, EbbError> {
    if parse_day(date).is_none() {
        return Err(invalid_date(date));
    }
    Ok(AsOfClient {
        date: date.to_owned(),
        rules,
    })
}

impl AsOfClient {
    pub fn date(&self) -> &str {
        &self.date
    }

    fn candidates(&self, purl_or_name: &str) -> Result<Candidates, EbbError> {
        let Some(custom) = &self.rules else {
            return check_candidates(purl_or_name);
        };
        let is_purl = purl_or_name.to_lowercase().starts_with("pkg:");
        Ok(Candidates {
            rules: custom
                .iter()
                .filter(|rule| {
                    if is_purl {
                        names(rule, purl_or_name)
                    } else {
                        rule.ecosystem == purl_or_name
                            || rule.purl.contains(&format!("/{purl_or_name}"))
                    }
                })
                .filter(|rule| !is_source_usage_rule(rule))
                .cloned()
                .collect(),
            ..Candidates::default()
        })
    }

    pub fn check(&self, purl_or_name: &str, version: &str) -> Result<Value, EbbError> {
        let date = self.date.as_str();
        let found = self.candidates(purl_or_name)?;
        let normalised = resolve_version_for_check(purl_or_name, version)?;
        let effective = if normalised == normalize_version_input(version) {
            version
        } else {
            &normalised
        };
        // Hide rules observed after the day.
        let visible: Vec<Arc<Rule>> = found
            .rules
            .iter()
            .filter(|rule| !js_cmp(&rule.provenance.observed_at, date).is_gt())
            .cloned()
            .collect();
        let mut matching = Vec::new();
        for rule in &visible {
            if rule_matches_version(rule, effective, &normalised)? {
                matching.push(rule);
            }
        }
        let mut matches = Vec::new();
        for rule in &matching {
            let scheduled = matches!(
                rule.event,
                LifecycleEvent::ScheduledEndOfLife | LifecycleEvent::EndOfExtendedSupport
            );
            let day = deadline_for_version(rule, &normalised);
            let reached = scheduled && day.as_deref().is_some_and(|d| !js_cmp(d, date).is_gt());
            let event = if reached {
                "end-of-life"
            } else {
                short_event(rule.event)
            };
            let left = match day.as_deref() {
                Some(day) => days_left(Some(day), date)?,
                None => None,
            };
            let mut item = Map::new();
            item.insert("ruleId".to_owned(), rule.id.clone().into());
            put(&mut item, "matchedVia", found.matched_via);
            item.insert("event".to_owned(), event.into());
            item.insert("date".to_owned(), day.into());
            item.insert("daysLeft".to_owned(), left.into());
            item.insert("replacement".to_owned(), rule.replacement.clone().into());
            item.insert("sources".to_owned(), rule.raw["sources"].clone());
            item.insert(
                "reviewedAt".to_owned(),
                rule.provenance.reviewed_at.clone().into(),
            );
            copy_field(&mut item, rule, "replacements");
            put(
                &mut item,
                "consequences",
                evaluate_rule_consequences(&rule.raw, Some(date))?,
            );
            matches.push(Value::Object(item));
        }
        let matches = order_matches(matches);
        let extended = matching
            .iter()
            .find(|rule| rule.event == LifecycleEvent::EndOfExtendedSupport)
            .and_then(|rule| rule.deadline.clone());
        let mut status = if found.rules.is_empty() {
            "no-data"
        } else {
            status_from_matches(&matches)
        }
        .to_owned();
        let mut reason = None;
        if status == "ok" && before_oldest_finished_line(&visible, effective, &normalised)? {
            status = "no-data".to_owned();
            reason = Some("before-oldest-line");
        }
        if let Some(extended) = extended.as_deref().filter(|day| !day.is_empty()) {
            if !js_cmp(date, extended).is_lt() {
                status = "end-of-life".to_owned();
            } else if status == "end-of-life" {
                status = "unsupported".to_owned();
            }
        }
        let typed: Vec<_> = matching.iter().map(|rule| &rule.typed).collect();
        let runtime = found.runtime.as_ref().or_else(|| {
            found
                .rules
                .iter()
                .find_map(|rule| rule.runtime_support.as_ref())
        });
        let mut result = Map::new();
        result.insert("schemaVersion".to_owned(), RESULT_SCHEMA_VERSION.into());
        result.extend(check_unmaintained(&found.evidence, &typed, Some(date)));
        result.extend(check_runtime_support(runtime, Some(date)));
        result.insert("status".to_owned(), status.clone().into());
        result.insert("matches".to_owned(), matches.into());
        result.insert("version".to_owned(), version.into());
        result.insert("asOf".to_owned(), date.into());
        put(&mut result, "extendedSupportUntil", extended);
        put(&mut result, "reason", reason);
        put(
            &mut result,
            "coverage",
            found.rules.is_empty().then_some("none"),
        );
        // A statement read after `date` was not known then.
        let known = found
            .statement
            .filter(|statement| !js_cmp(statement.accessed_at, date).is_gt());
        if reason.is_none() {
            result.extend(judge_statement(known, &status, &normalised)?);
        }
        Ok(result.into())
    }

    pub fn check_all(&self, items: &[CheckAllItem]) -> Value {
        check_all_with(items, |purl, version| self.check(purl, version))
    }

    /// The rules visible on the day, with reached scheduled ends shown as ended.
    pub fn rules_for(&self, purl: &str, event: Option<&str>) -> Result<Vec<Value>, EbbError> {
        let all = match &self.rules {
            Some(custom) => custom
                .iter()
                .filter(|rule| names(rule, purl))
                .cloned()
                .collect(),
            None => rules_for(purl, None)?,
        };
        Ok(all
            .iter()
            .filter(|rule| !js_cmp(&rule.provenance.observed_at, &self.date).is_gt())
            .map(|rule| {
                let mut raw = rule.raw.clone();
                let reached = rule
                    .deadline
                    .as_deref()
                    .is_some_and(|day| !js_cmp(day, &self.date).is_gt());
                if rule.event == LifecycleEvent::ScheduledEndOfLife && reached {
                    raw["event"] = "end-of-life".into();
                    raw["severity"] = REACHED_SEVERITY.into();
                }
                raw
            })
            .filter(|rule| event.is_none_or(|event| rule["event"] == event))
            .collect())
    }

    pub fn replacement_for(&self, purl: &str, version: &str) -> Result<Option<String>, EbbError> {
        let result = self.check(purl, version)?;
        Ok(result["matches"]
            .as_array()
            .into_iter()
            .flatten()
            .find_map(|found| found["replacement"].as_str())
            .map(str::to_owned))
    }

    /// `options.as_of` and `options.rules` are replaced by the client's.
    pub fn upcoming(&self, options: &UpcomingOptions) -> Result<Value, EbbError> {
        upcoming(&UpcomingOptions {
            as_of: Some(&self.date),
            rules: self.rules.as_deref(),
            within: options.within,
            ecosystem: options.ecosystem,
            purls: options.purls,
        })
    }

    pub fn sources_of(&self, rule_id: &str) -> Result<Value, EbbError> {
        sources_of(
            rule_id,
            &SourcesOfOptions {
                as_of: Some(&self.date),
                rules: self.rules.as_deref(),
                registries: None,
            },
        )
    }

    pub fn supported_versions(&self, purl_or_name: &str) -> Result<Value, EbbError> {
        supported_versions(
            purl_or_name,
            &SupportedVersionsOptions {
                as_of: Some(&self.date),
                rules: self.rules.as_deref(),
                lts_only: false,
            },
        )
    }
}

/// Projects a scan onto a future day. `rules` defaults to the bundled rules.
pub fn apply_as_of(
    result: &Value,
    date: &str,
    rules: Option<&[Arc<Rule>]>,
) -> Result<Value, EbbError> {
    let reached = |event: LifecycleEvent, deadline: Option<&str>| {
        event == LifecycleEvent::ScheduledEndOfLife
            && deadline.is_some_and(|day| !js_cmp(day, date).is_gt())
    };
    let ids: HashSet<String> = match rules {
        Some(rules) => rules
            .iter()
            .filter(|rule| reached(rule.event, rule.deadline.as_deref()))
            .map(|rule| rule.id.clone())
            .collect(),
        None => bundled_rules()?
            .into_iter()
            .filter(|rule| reached(rule.event, rule.deadline.as_deref()))
            .map(|rule| rule.id)
            .collect(),
    };
    let mut out = result.clone();
    out["asOf"] = date.into();
    for finding in out["findings"].as_array_mut().into_iter().flatten() {
        if !finding["ruleId"]
            .as_str()
            .is_some_and(|id| ids.contains(id))
        {
            continue;
        }
        let summary = format!(
            "As of {date}, this has ended (deadline {}). {}",
            finding["deadline"].as_str().unwrap_or("undefined"),
            finding["summary"].as_str().unwrap_or_default()
        );
        finding["severity"] = REACHED_SEVERITY.into();
        finding["summary"] = summary.into();
    }
    Ok(out)
}
