//! Ported from `src/create.ts`: an instance scoped to the ecosystems it is given.

use std::collections::HashMap;
use std::sync::Arc;

use serde_json::{Map, Value, json};

use crate::check_all_core::check_all_with;
use crate::check_core::{
    Candidates, CheckOptions, before_oldest_finished_line, check_without_version, copy_field,
    ecosystem_rules, normalize_version_input, order_matches, put, resolve_version_for_check,
    short_event, status_from_matches, version_for_check,
};
use crate::confidence::confidence_of;
use crate::cpe::{is_cpe_input, resolve_cpe};
use crate::data::load::{load_ecosystem, load_support_context_data};
use crate::data_update::runtime_support::check_runtime_support;
use crate::data_update::unmaintained::check_unmaintained;
use crate::data_update::unpatched::unpatched_after_eol;
use crate::errors::EbbError;
use crate::line_states::check_line_state;
use crate::product_name::{ProductRecord, products_from_rules, rank_products_for_name};
use crate::purl::{js_trim, normalize_purl, purl_identity};
use crate::purl_alias::registered_rule_alias;
use crate::registry::{deadline_for_version, is_component_rule};
use crate::replacement_core::format_replacement;
use crate::result::days_left;
use crate::rule_match::{Rule, rule_matches_version};
use crate::support_context::{
    ResolveSupportContextInput, normalize_support_context, resolve_support_context,
};
use crate::support_statement::{judge_statement, support_statement};
use crate::types::result::{CheckAllItem, RESULT_SCHEMA_VERSION};

/// An ecosystem name, preloaded ecosystem data, or rules.
pub enum EcosystemInput {
    Name(String),
    Data {
        ecosystem: Option<String>,
        rules: Vec<Value>,
        /// The registry document.
        data: Option<Value>,
    },
    Rules(Vec<Value>),
}

#[derive(Default)]
pub struct EbbInstance {
    /// The ecosystems loaded in this instance.
    pub loaded_ecosystems: Vec<String>,
    version_index: HashMap<String, Vec<Arc<Rule>>>,
    full_index: HashMap<String, Vec<Arc<Rule>>>,
    evidence: HashMap<String, Vec<Value>>,
    runtime: HashMap<String, Value>,
    claims: Vec<Value>,
    fixes: Vec<Value>,
    catalog: Vec<ProductRecord>,
    as_of: Option<String>,
}

fn items<'a>(value: &'a Value, key: &str) -> impl Iterator<Item = &'a Value> {
    value[key].as_array().into_iter().flatten()
}

impl EbbInstance {
    fn index_rules(&mut self, rules: &[Arc<Rule>]) -> Result<(), EbbError> {
        for rule in rules {
            rule.range()?;
        }
        for rule in rules {
            let identity = purl_identity(&rule.purl)?;
            if let Some(runtime) = &rule.runtime_support {
                self.runtime.insert(identity.clone(), runtime.clone());
            }
            if is_component_rule(rule) {
                let bucket = self.version_index.entry(identity.clone()).or_default();
                bucket.push(rule.clone());
            }
            self.full_index
                .entry(identity)
                .or_default()
                .push(rule.clone());
        }
        Ok(())
    }

    fn index_rows<'a>(
        &mut self,
        unmaintained: impl IntoIterator<Item = &'a Value>,
        runtime: impl IntoIterator<Item = &'a Value>,
    ) {
        let purl = |row: &Value| row["purl"].as_str().unwrap_or_default().to_owned();
        for row in unmaintained {
            let entry = self.evidence.entry(purl(row)).or_default();
            entry.extend(items(row, "evidence").cloned());
        }
        for row in runtime {
            self.runtime.insert(purl(row), row.clone());
        }
    }

    fn index_support(&mut self, data: &Value) {
        self.claims.extend(items(data, "claims").cloned());
        self.fixes.extend(items(data, "fixes").cloned());
    }
}

/// Creates an instance loaded with only the specified ecosystems.
pub fn create_ebb(
    ecosystems: Vec<EcosystemInput>,
    as_of: Option<String>,
) -> Result<EbbInstance, EbbError> {
    let mut instance = EbbInstance {
        as_of,
        ..EbbInstance::default()
    };
    let mut names = Vec::new();
    let mut all: Vec<Arc<Rule>> = Vec::new();
    let custom = |rules: &[Value]| -> Result<Vec<Arc<Rule>>, EbbError> {
        rules.iter().map(Rule::from_value).collect()
    };
    for input in ecosystems {
        match input {
            EcosystemInput::Name(name) => {
                let loaded = load_ecosystem(&name)?;
                let rules = ecosystem_rules(&loaded);
                instance.index_rules(&rules)?;
                instance.index_rows(&loaded.unmaintained, &loaded.runtime_support);
                if let Some(data) = load_support_context_data(&name)? {
                    instance.index_support(&data);
                }
                names.push(name);
                all.extend(rules);
            }
            EcosystemInput::Rules(rules) => {
                let rules = custom(&rules)?;
                instance.index_rules(&rules)?;
                names.extend(
                    rules
                        .first()
                        .map(|r| r.ecosystem.clone())
                        .filter(|e| !e.is_empty()),
                );
                all.extend(rules);
            }
            EcosystemInput::Data {
                ecosystem,
                rules,
                data,
            } => {
                names.extend(ecosystem.filter(|e| !e.is_empty()));
                let rules = custom(&rules)?;
                instance.index_rules(&rules)?;
                if let Some(data) = &data {
                    instance.index_rows(items(data, "unmaintained"), items(data, "runtimeSupport"));
                    instance.index_support(&data["supportContext"]);
                }
                all.extend(rules);
            }
        }
    }
    let typed: Vec<_> = all.iter().map(|rule| rule.typed.clone()).collect();
    instance.catalog = products_from_rules(&typed)?;
    for name in names {
        if !instance.loaded_ecosystems.contains(&name) {
            instance.loaded_ecosystems.push(name);
        }
    }
    Ok(instance)
}

fn to_match(
    rule: &Rule,
    version: &str,
    as_of: Option<&str>,
    matched_via: Option<&str>,
) -> Result<Value, EbbError> {
    let date = deadline_for_version(rule, version);
    let left = match as_of {
        Some(as_of) => days_left(date.as_deref(), as_of)?,
        None => None,
    };
    let mut found = Map::new();
    found.insert("ruleId".to_owned(), rule.id.clone().into());
    found.insert("event".to_owned(), short_event(rule.event).into());
    found.insert("date".to_owned(), date.into());
    found.insert("daysLeft".to_owned(), left.into());
    found.insert("replacement".to_owned(), rule.replacement.clone().into());
    found.insert("sources".to_owned(), rule.raw["sources"].clone());
    found.insert(
        "reviewedAt".to_owned(),
        rule.provenance.reviewed_at.clone().into(),
    );
    found.insert(
        "confidence".to_owned(),
        confidence_of(&rule.raw).as_str().into(),
    );
    if let Some(observation) = unpatched_after_eol(rule, as_of) {
        found.insert("unpatchedAfterEol".to_owned(), json!(observation));
    }
    copy_field(&mut found, rule, "replacements");
    // Assigned after the match is built, so the key comes last.
    put(&mut found, "matchedVia", matched_via);
    Ok(found.into())
}

fn is_purl(value: &str) -> bool {
    value.to_lowercase().starts_with("pkg:")
}

impl EbbInstance {
    fn candidates(&self, purl_or_name: &str) -> Result<Candidates, EbbError> {
        let of = |identity: &str| {
            self.version_index
                .get(identity)
                .cloned()
                .unwrap_or_default()
        };
        let (identity, alias) = if is_purl(purl_or_name) {
            let identity = purl_identity(&normalize_purl(purl_or_name)?)?;
            let alias = registered_rule_alias(&identity)
                .filter(|_| !self.full_index.contains_key(&identity));
            (identity, alias)
        } else {
            let ranked = rank_products_for_name(purl_or_name, &self.catalog);
            let Some(widest) = ranked.first() else {
                return Ok(Candidates::default());
            };
            if ranked
                .get(1)
                .is_some_and(|next| widest.rules.len() <= next.rules.len())
            {
                return Ok(Candidates::default());
            }
            (purl_identity(&widest.purl)?, None)
        };
        Ok(Candidates {
            rules: of(alias.unwrap_or(&identity)),
            matched_via: alias.map(|_| "alias"),
            evidence: self
                .evidence
                .get(&identity)
                .or_else(|| self.evidence.get(alias?))
                .cloned()
                .unwrap_or_default(),
            runtime: self
                .runtime
                .get(&identity)
                .or_else(|| self.runtime.get(alias?))
                .cloned(),
            statement: support_statement(&identity).or_else(|| support_statement(alias?)),
        })
    }

    pub fn check(
        &self,
        purl_or_name: &str,
        version_input: Option<&str>,
        options: &CheckOptions,
    ) -> Result<Value, EbbError> {
        let as_of = options.as_of.or(self.as_of.as_deref());
        if let Some(as_of) = as_of {
            days_left(None, as_of)?;
        }
        let (requested, context) = normalize_support_context(purl_or_name, options.context)?;
        let cpe = is_cpe_input(purl_or_name).then(|| resolve_cpe(purl_or_name));
        let cpe_purl = cpe.as_ref().and_then(|cpe| cpe.purl.as_deref());
        let found = match &cpe {
            Some(cpe) if cpe.purl.is_none() => Candidates::default(),
            _ => self.candidates(cpe_purl.unwrap_or(purl_or_name))?,
        };
        let alias = cpe_purl.map(|_| "alias").or(found.matched_via);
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
                alias,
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
        let mut matches = Vec::new();
        for rule in &matching {
            matches.push(to_match(rule, &normalised, as_of, alias)?);
        }
        let matches = order_matches(matches);
        let mut support = None;
        if requested {
            let subject = cpe_purl
                .or_else(|| is_purl(purl_or_name).then_some(purl_or_name))
                .or_else(|| matching.first().map(|rule| rule.purl.as_str()));
            if let Some(subject) = subject {
                support = Some(resolve_support_context(&ResolveSupportContextInput {
                    purl: &purl_identity(&normalize_purl(subject)?)?,
                    version: &version,
                    normalized_version: &normalised,
                    as_of,
                    context: &context,
                    snapshot: &json!({ "source": "instance", "version": null, "contentDigest": null }),
                    snapshot_key: "instance",
                    claims: &self.claims,
                    fixes: &self.fixes,
                }));
            }
        }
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
        let typed: Vec<_> = matching.iter().map(|rule| &rule.typed).collect();
        let mut result = Map::new();
        result.insert("schemaVersion".to_owned(), RESULT_SCHEMA_VERSION.into());
        result.extend(check_unmaintained(&found.evidence, &typed, as_of));
        result.extend(check_runtime_support(found.runtime.as_ref(), as_of));
        result.insert("status".to_owned(), status.clone().into());
        result.insert("matches".to_owned(), matches.into());
        result.insert("version".to_owned(), version.clone().into());
        put(&mut result, "asOf", as_of);
        put(&mut result, "reason", reason);
        put(
            &mut result,
            "coverage",
            found.rules.is_empty().then_some("none"),
        );
        if reason.is_none() {
            result.extend(judge_statement(found.statement, &status, &normalised)?);
        }
        put(&mut result, "supportContext", support);
        if let Some(rows) = options.line_states {
            let subject = cpe_purl.unwrap_or(purl_or_name);
            let identity = is_purl(subject)
                .then(|| purl_identity(&normalize_purl(subject)?))
                .transpose()?;
            let state = check_line_state(Some(rows), identity.as_deref(), &normalised, as_of);
            put(&mut result, "lineState", state.map(|state| json!(state)));
        }
        Ok(result.into())
    }

    pub fn check_all(&self, items: &[CheckAllItem]) -> Value {
        check_all_with(items, |purl, version| {
            self.check(purl, Some(version), &CheckOptions::default())
        })
    }

    /// The rules of a component, unsorted.
    pub fn rules_for(&self, purl: &str, event: Option<&str>) -> Result<Vec<Arc<Rule>>, EbbError> {
        let identity = purl_identity(&normalize_purl(purl)?)?;
        let rules = self.full_index.get(&identity).or_else(|| {
            self.full_index
                .get(registered_rule_alias(&identity).unwrap_or(&identity))
        });
        Ok(rules
            .into_iter()
            .flatten()
            .filter(|rule| {
                event
                    .filter(|event| !event.is_empty())
                    .is_none_or(|event| rule.event.as_str() == event)
            })
            .cloned()
            .collect())
    }

    pub fn replacement_for(&self, purl: &str, version: &str) -> Result<Option<String>, EbbError> {
        let result = self.check(purl, Some(version), &CheckOptions::default())?;
        let found = result["matches"]
            .as_array()
            .into_iter()
            .flatten()
            .find(|found| {
                found["replacement"]
                    .as_str()
                    .is_some_and(|text| !js_trim(text).is_empty())
            });
        let Some(found) = found else { return Ok(None) };
        let formatted = format_replacement(
            purl,
            found["ruleId"].as_str().unwrap_or_default(),
            found["replacement"].as_str().unwrap_or_default(),
        )?;
        Ok(formatted.filter(|text| !js_trim(text).is_empty()))
    }
}
