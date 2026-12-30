//! Result shapes from `src/result.ts`, `src/check-core.ts` and `src/check-all-core.ts`.
//! Fields are declared in the order TypeScript writes them, which is the output order.

use super::domain::{
    EvidenceSource, MatchConsequences, MigrationGuidance, ReplacementItem, ReplacementRequirements,
};
use super::registry::{NoSuccessor, RuleConfidence};
use indexmap::IndexMap;
use serde::{Deserialize, Serialize};
use serde_json::Value;

pub const RESULT_SCHEMA_VERSION: u8 = 1;

string_enum!(ResultStatus {
    Ok = "ok", Deprecated = "deprecated", Unsupported = "unsupported", EndOfLife = "end-of-life",
    Removed = "removed", Scheduled = "scheduled", NoData = "no-data",
});

string_enum!(DatePrecision { Day = "day", Month = "month" });

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Advisory {
    pub id: String,
    pub url: String,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UnpatchedAfterEol {
    pub count: u64,
    pub observed_at: String,
    pub source: String,
    pub advisories: Vec<Advisory>,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CheckMatch {
    pub rule_id: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub matched_via: Option<String>,
    /// Never `ok` or `no-data`.
    pub event: ResultStatus,
    pub date: Option<String>,
    pub days_left: Option<i64>,
    pub replacement: Option<String>,
    pub sources: Vec<EvidenceSource>,
    pub reviewed_at: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub confidence: Option<RuleConfidence>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub unpatched_after_eol: Option<UnpatchedAfterEol>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub date_precision: Option<DatePrecision>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub replacements: Option<Vec<ReplacementItem>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub no_successor: Option<NoSuccessor>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub migration: Option<MigrationGuidance>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub requires: Option<ReplacementRequirements>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub consequences: Option<MatchConsequences>,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SupportStatement {
    pub url: String,
    pub accessed_at: String,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CheckResult {
    pub schema_version: u8,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub unmaintained_evidence: Option<Vec<Value>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub runtime_support: Option<Value>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub runtime_status: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub stranded: Option<bool>,
    pub status: ResultStatus,
    pub matches: Vec<CheckMatch>,
    pub version: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub as_of: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub extended_support_until: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub reason: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub coverage: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub support_context: Option<Value>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub line_state: Option<Value>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub support_statement: Option<SupportStatement>,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct CheckAllItem {
    pub purl: String,
    pub version: String,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct CheckAllError {
    /// Always `error`.
    pub status: String,
    pub index: usize,
    pub code: String,
    pub message: String,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(untagged)]
pub enum CheckAllEntry {
    Error(CheckAllError),
    Result(Box<CheckResult>),
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CheckAllSummary {
    pub total: u64,
    pub by_status: IndexMap<String, u64>,
    pub by_event: IndexMap<String, u64>,
    pub errors: u64,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct CheckAllResult {
    pub results: Vec<CheckAllEntry>,
    pub summary: CheckAllSummary,
}
