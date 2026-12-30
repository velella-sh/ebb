//! Ported from `src/evidence-gates.ts`.

use serde_json::Value;

pub const GATE_VERSION: &str = "ebb-gates@73";
pub const AUTHORITY_TOOL: &str = "ebb-gates-authority@15";

/// `previousGateVersions`: every run from 72 down to 3, newest first.
pub fn previous_gate_versions() -> impl Iterator<Item = String> {
    (3..=72).rev().map(|run| format!("ebb-gates@{run}"))
}

pub const COMMON_GATES: [&str; 10] = [
    "schema",
    "rule-cases",
    "source-reachable",
    "archive-verified",
    "claim-on-source",
    "purl-canonical",
    "range-sane",
    "no-conflict",
    "no-duplicate",
    "successor-valid",
];

pub fn evidence_gate_names(rule: &Value) -> Vec<&'static str> {
    let dated = rule["deadline"].as_str().is_some_and(|day| !day.is_empty())
        || rule["releaseLineDeadlines"]
            .as_object()
            .is_some_and(|lines| !lines.is_empty());
    let mut names = COMMON_GATES.to_vec();
    if dated {
        names.push("date-on-source");
    }
    names
}
