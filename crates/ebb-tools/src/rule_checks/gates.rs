//! Ported from `tools/rule-checks/gates.ts`.

use serde_json::Value;
use velella_ebb::evidence_gates::{COMMON_GATES, evidence_gate_names};

pub use velella_ebb::evidence_gates::{AUTHORITY_TOOL, GATE_VERSION};

/// How a rule's evidence is read.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum RuleKind {
    RegistryFlag,
    VendorPage,
}

/// The gates of a kind of rule.
pub fn gate_set(_kind: RuleKind) -> &'static [&'static str] {
    &COMMON_GATES
}

/// The gates a rule must pass.
pub fn required_gates(_kind: RuleKind, rule: &Value) -> Vec<&'static str> {
    evidence_gate_names(rule)
}
