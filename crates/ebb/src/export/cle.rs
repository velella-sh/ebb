//! Stub for `src/export/cle.ts`.
//!
//! Types to port: CleEvent, CleDocument.
//!
//! Data to port: CLE_SCHEMA.

use crate::errors::EbbError;
use serde_json::Value;

/// TS: `exportCle(rules: readonly RegistryV2Rule[]): { documents: CleDocument[]; skipped: number }`
pub fn export_cle(_rules: &[crate::types::registry::RegistryRule]) -> Result<Value, EbbError> {
    todo!()
}

/// TS: `exportActiveCle(data?: ActiveData): Promise<ReturnType<typeof exportCle>>`
pub fn export_active_cle(_data: Option<&Value>) -> Result<Value, EbbError> {
    todo!()
}
