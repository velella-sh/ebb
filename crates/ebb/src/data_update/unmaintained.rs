//! Stub for `src/data-update/unmaintained.ts`.
//!
//! Types to port: UnmaintainedEvidence, UnmaintainedPackage.
//!
//! Data to port: loadedUnmaintained.

use crate::errors::EbbError;
use serde_json::Value;

/// TS: `publicationAge(lastPublishedAt: string, observedAt: string): number`
pub fn publication_age(_last_published_at: &str, _observed_at: &str) -> Result<f64, EbbError> {
    todo!()
}

/// TS: `visibleUnmaintained(observations: Iterable<UnmaintainedEvidence>, asOf?: string): { unmaintainedEvidence?: UnmaintainedEvidence[] }`
pub fn visible_unmaintained(
    _observations: &[Value],
    _as_of: Option<&str>,
) -> Result<Value, EbbError> {
    todo!()
}

/// TS: `checkUnmaintained(evidence: readonly UnmaintainedEvidence[] = [], rules: readonly Pick<RegistryV2Rule, "unmaintainedEvidence">[], asOf?: string)`
pub fn check_unmaintained(
    _evidence: Option<&[Value]>,
    _rules: &[Value],
    _as_of: Option<&str>,
) -> Result<Value, EbbError> {
    todo!()
}
