//! Rule and registry shapes from `src/registry.ts`.
//!
//! These read a rule. TypeScript prints a rule with its keys in the order of the file, and a struct
//! cannot keep that order: keep the parsed `serde_json::Value` wherever a rule is written out again.

use super::domain::{
    ConsequenceMilestoneDefinition, EvidenceSource, MigrationGuidance, ReplacementItem,
    ReplacementRequirements, Severity, UsageMatcher,
};
use indexmap::IndexMap;
use serde::{Deserialize, Serialize};
use serde_json::Value;

pub const REGISTRY_V2_SCHEMA_VERSION: &str = "ebb.registry.v2";
pub const DEFAULT_MAX_REVIEW_AGE_DAYS: i64 = 365;

string_enum!(LifecycleEvent {
    Deprecated = "deprecated", EndOfSupport = "end-of-support", EndOfLife = "end-of-life",
    Removed = "removed", ScheduledEndOfLife = "scheduled-end-of-life",
    EndOfActiveSupport = "end-of-active-support", EndOfExtendedSupport = "end-of-extended-support",
});

string_enum!(ProvenanceMethod { Manual = "manual", Imported = "imported", Upstream = "upstream" });

string_enum!(RuleConfidence { Confirmed = "confirmed", Likely = "likely", Tentative = "tentative" });

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct ProvenanceCheck {
    pub check: String,
    pub result: String,
    pub at: String,
    pub tool: String,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Provenance {
    pub observed_at: String,
    pub reviewed_at: String,
    pub reviewer: String,
    pub method: ProvenanceMethod,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub reviewers: Option<Vec<String>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub importer: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub importer_version: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub checks: Option<Vec<ProvenanceCheck>>,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct SingleSource {
    pub reason: String,
    pub note: String,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NoDeadline {
    pub reason: String,
    pub source: String,
    pub checked_at: String,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct NoSuccessor {
    pub reason: String,
    pub source: String,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RegistryRule {
    pub id: String,
    pub ecosystem: String,
    pub purl: String,
    pub vers: String,
    pub event: LifecycleEvent,
    pub title: String,
    pub summary: String,
    pub severity: Severity,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub replacement: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub replacements: Option<Vec<ReplacementItem>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub requires: Option<ReplacementRequirements>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub deadline: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub release_line_deadlines: Option<IndexMap<String, String>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub end_of_life_month: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub estimated: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub usage_scope: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub calendar_sequence: Option<i64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub release_date: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub lts: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub single_source: Option<SingleSource>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub no_deadline: Option<NoDeadline>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub no_successor: Option<NoSuccessor>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub confidence: Option<RuleConfidence>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub confidence_note: Option<String>,
    pub sources: Vec<EvidenceSource>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub unmaintained_evidence: Option<Vec<Value>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub runtime_support: Option<Value>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub consequences: Option<Vec<ConsequenceMilestoneDefinition>>,
    pub provenance: Provenance,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub migration: Option<MigrationGuidance>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub usage: Option<Vec<UsageMatcher>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub renamed_from: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub source_checked_at: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub source_status: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub url: Option<String>,
    /// The `x-` ecosystem hints.
    #[serde(flatten)]
    pub extensions: IndexMap<String, Value>,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Freshness {
    pub max_review_age_days: i64,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Registry {
    pub schema_version: String,
    pub ecosystem: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub freshness: Option<Freshness>,
    pub rules: Vec<RegistryRule>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub unmaintained: Option<Vec<Value>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub runtime_support: Option<Vec<Value>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub support_context: Option<Value>,
}
