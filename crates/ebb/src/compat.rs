//! Stub for `src/compat.ts`.
//!
//! Types to port: CompatibilityRequirement, CompatibilitySource, CompatibilityRow, CompatibilityTable, EvidenceKind, EvidenceFilter, EvidenceQueryOptions, EvidenceQuery, EvidenceDisposition, EvidenceClaimDecision, EvidenceResolution, ArchivedObservation, EvidenceReplayResult, GpuOs, GpuCompatibilityQuery, GpuCompatibilityEvidence, GpuCompatibilityResult, SupportResult, FirstSupportingResult, JavascriptCompatibilityRuntime, JavascriptCompatibilityQuery, JavascriptCompatibilityConstraint, JavascriptCompatibilityCandidate, JavascriptCompatibilityResult, DatabaseDriverCompatibilityQuery, DatabaseDriverCompatibilityConstraint, DatabaseDriverCompatibilityCandidate, DatabaseDriverCompatibilityResult, JointCompatibilityResult, KubernetesCompatibilityComponent, KubernetesCompatibilityQuery, KubernetesCompatibilityConstraint, KubernetesCompatibilityCandidate, KubernetesCompatibilityIntersection, KubernetesCompatibilityResult, CompatibilityReader.

use crate::errors::EbbError;
use serde_json::Value;

/// TS: `resolveEvidence(tables: CompatibilityTable | readonly CompatibilityTable[], query: EvidenceQuery): EvidenceResolution`
pub fn resolve_evidence(_tables: &Value, _query: &Value) -> Result<Value, EbbError> {
    todo!()
}

/// TS: `replayEvidence(observations: readonly ArchivedObservation[], query: EvidenceQuery): EvidenceReplayResult`
pub fn replay_evidence(_observations: &[Value], _query: &Value) -> Result<Value, EbbError> {
    todo!()
}

/// TS: `createCompatibilityReader(tables: readonly CompatibilityTable[]): CompatibilityReader`
pub fn create_compatibility_reader(_tables: &[Value]) -> Result<Value, EbbError> {
    todo!()
}

/// TS: `bundledCompatibilityTables(): readonly CompatibilityTable[]`
pub fn bundled_compatibility_tables() -> Result<Vec<Value>, EbbError> {
    todo!()
}

/// TS: `requirementsOf(purl: string, version: string): readonly CompatibilityRow[]`
pub fn requirements_of(_purl: &str, _version: &str) -> Result<Vec<Value>, EbbError> {
    todo!()
}

/// TS: `supports(purlOrQuery: | string | JavascriptCompatibilityQuery | DatabaseDriverCompatibilityQuery | WidenedCompatibilityQuery | KubernetesCompatibilityQuery | GpuCompatibilityQuery, version?: string, runtimePurl?: string, runtimeVersion?: string, options?: EvidenceQueryOptions): SupportResult | JointCompatibilityResult`
pub fn supports(
    _purl_or_query: &Value,
    _version: Option<&str>,
    _runtime_purl: Option<&str>,
    _runtime_version: Option<&str>,
    _options: Option<&Value>,
) -> Result<Value, EbbError> {
    todo!()
}

/// TS: `firstSupporting(purl: string, runtimePurl: string, runtimeVersion: string, options?: EvidenceQueryOptions): FirstSupportingResult`
pub fn first_supporting(
    _purl: &str,
    _runtime_purl: &str,
    _runtime_version: &str,
    _options: Option<&Value>,
) -> Result<Value, EbbError> {
    todo!()
}

/// TS: `documentedSupport(purl: string, version: string, runtimePurl: string, runtimeVersion: string, options?: Omit<EvidenceQueryOptions, "evidence" | "kind">): SupportResult`
pub fn documented_support(
    _purl: &str,
    _version: &str,
    _runtime_purl: &str,
    _runtime_version: &str,
    _options: Option<&Value>,
) -> Result<Value, EbbError> {
    todo!()
}

/// TS: `resolveBundledEvidence(query: EvidenceQuery): EvidenceResolution`
pub fn resolve_bundled_evidence(_query: &Value) -> Result<Value, EbbError> {
    todo!()
}
