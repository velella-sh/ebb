//! Stub for `src/create.ts`.
//!
//! Types to port: EcosystemDataInput, EcosystemInput, CreateEbbOptions, EbbInstance.

use crate::errors::EbbError;
use serde_json::Value;

/// TS: `createEbb(options: CreateEbbOptions): EbbInstance`
pub fn create_ebb(_options: &Value) -> Result<Value, EbbError> {
    todo!()
}
