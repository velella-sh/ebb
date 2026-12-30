//! Ported from `src/domain.ts`: the lifecycle data types.

use serde::{Deserialize, Serialize};

string_enum!(Severity { Info = "info", Low = "low", Medium = "medium", High = "high", Critical = "critical" });

string_enum!(SourceLanguage {
    Javascript = "javascript", Typescript = "typescript", Python = "python", Go = "go", Rust = "rust",
    Csharp = "csharp", Java = "java", Kotlin = "kotlin", Ruby = "ruby", Json = "json", Yaml = "yaml",
    Toml = "toml", Ini = "ini", Php = "php", Swift = "swift", Dart = "dart",
});

string_enum!(SymbolShape {
    Call = "call", Construct = "construct", Reference = "reference", Method = "method", Option = "option",
});

string_enum!(ReplacementKind { Successor = "successor", Alternative = "alternative", Upgrade = "upgrade" });

string_enum!(
    /// Why relocation traversal stopped.
    RelocationStop { Resolved = "resolved", Cycle = "cycle", MissingPom = "missing-pom", DepthLimit = "depth-limit" }
);

string_enum!(DataOrigin { Bundled = "bundled", Cache = "cache", Pinned = "pinned" });

string_enum!(ConsequenceEvent {
    Deprecation = "deprecation", MaintenanceEnd = "maintenance-end", SecurityEnd = "security-end",
    CreationBlock = "creation-block", UpdateBlock = "update-block", Billing = "billing",
    ForcedUpgrade = "forced-upgrade", ApiDisablement = "api-disablement", Shutdown = "shutdown",
});

string_enum!(ConsequenceOperation {
    Create = "create", Update = "update", Deploy = "deploy", Invoke = "invoke", Use = "use", None = "none",
});

string_enum!(ConsequenceScope {
    Runtime = "runtime", Function = "function", Service = "service", Resource = "resource",
    Package = "package", Account = "account", Api = "api",
});

string_enum!(ConsequenceDatePrecision { Day = "day", Month = "month", Range = "range" });

string_enum!(ConsequenceProjection {
    Documented = "documented", Projected = "projected", Conditional = "conditional",
});

string_enum!(ConsequenceStatus {
    Available = "available", Deprecated = "deprecated", Restricted = "restricted", Blocked = "blocked",
    Uncertain = "uncertain", Unknown = "unknown",
});

/// An authoritative page a lifecycle claim was read from.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EvidenceSource {
    pub title: String,
    pub url: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub accessed_at: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub archive_url: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub archived_at: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub pointer: Option<String>,
}

/// One way a deprecated API can appear in source.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "kebab-case")]
pub enum UsageMatcher {
    Import {
        language: SourceLanguage,
        module: String,
    },
    Call {
        language: SourceLanguage,
        module: String,
        targets: Vec<String>,
    },
    #[serde(rename_all = "camelCase")]
    ConfigKey {
        language: SourceLanguage,
        key: String,
        #[serde(skip_serializing_if = "Option::is_none")]
        value_includes: Option<String>,
    },
    Symbol {
        language: SourceLanguage,
        #[serde(skip_serializing_if = "Option::is_none")]
        module: Option<String>,
        symbol: String,
        shape: SymbolShape,
        #[serde(skip_serializing_if = "Option::is_none")]
        option: Option<String>,
        #[serde(skip_serializing_if = "Option::is_none")]
        argument: Option<i64>,
        #[serde(skip_serializing_if = "Option::is_none")]
        replacement: Option<String>,
    },
}

string_enum!(StepTargets { Declaration = "declaration", Usages = "usages", All = "all" });

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct MigrationGuidanceStep {
    pub id: String,
    pub title: String,
    pub instructions: String,
    pub targets: StepTargets,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct VerificationCommand {
    pub command: String,
    pub purpose: String,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct MigrationGuidance {
    pub constraints: Vec<String>,
    pub steps: Vec<MigrationGuidanceStep>,
    pub verification: Vec<VerificationCommand>,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct ReplacementRequirements {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub node: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub python: Option<String>,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct ReplacementItem {
    pub purl: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub vers: Option<String>,
    pub name: String,
    pub kind: ReplacementKind,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub note: Option<String>,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct RelocationHop {
    pub from: String,
    pub to: String,
    pub pom: String,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct RelocationPath {
    pub hops: Vec<RelocationHop>,
    pub stop: RelocationStop,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct RelocatedReplacement {
    #[serde(flatten)]
    pub item: ReplacementItem,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub relocation: Option<RelocationPath>,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DataInfo {
    pub source: DataOrigin,
    pub version: String,
    pub created_at: Option<String>,
    pub reviewed_through: String,
    pub age_days: i64,
    pub stale: bool,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct FindingLocation {
    pub path: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub line: Option<u64>,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LifecycleFinding {
    pub id: String,
    pub rule_id: String,
    pub detector: String,
    pub title: String,
    pub summary: String,
    pub severity: Severity,
    pub location: FindingLocation,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub version: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub deadline: Option<String>,
    pub sources: Vec<EvidenceSource>,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct LifecycleScan {
    pub root: String,
    pub findings: Vec<LifecycleFinding>,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct ConsequenceRange {
    pub from: String,
    pub to: String,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ConsequenceSource {
    pub title: String,
    pub url: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub accessed_at: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub archive_url: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub archived_at: Option<String>,
    pub pointer: String,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ConsequenceMilestoneDefinition {
    pub id: String,
    pub event: ConsequenceEvent,
    pub operation: ConsequenceOperation,
    pub scope: ConsequenceScope,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub date: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub range: Option<ConsequenceRange>,
    pub date_precision: ConsequenceDatePrecision,
    pub projection: ConsequenceProjection,
    pub source: ConsequenceSource,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub note: Option<String>,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ConsequenceMilestone {
    #[serde(flatten)]
    pub definition: ConsequenceMilestoneDefinition,
    pub rule_id: String,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct ConsequenceOperationState {
    pub operation: ConsequenceOperation,
    pub scope: ConsequenceScope,
    pub status: ConsequenceStatus,
    pub evidence: Vec<String>,
    pub reason: String,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct MatchConsequences {
    pub milestones: Vec<ConsequenceMilestone>,
    pub operations: Vec<ConsequenceOperationState>,
}
