//! Stub for `src/package-maintenance.ts`.
//!
//! Types to port: PackageMaintenance, PackageMaintenanceEvidence.

use crate::errors::EbbError;
use serde_json::Value;

/// TS: `classifyPackageMaintenance(evidence: readonly PackageMaintenanceEvidence[], options: { asOf?: string } = {}): PackageMaintenance`
pub fn classify_package_maintenance(
    _evidence: &[Value],
    _options: Option<&Value>,
) -> Result<Value, EbbError> {
    todo!()
}
