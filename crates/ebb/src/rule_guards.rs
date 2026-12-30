//! Stub for `src/rule-guards.ts`.
//!
//! Types to port: RegistryDefinition, Registry, RegistryValidationError (an error: use EbbError or a local type).

use crate::errors::EbbError;
use serde_json::Value;

/// TS: `isMigrationGuidance(value: unknown): value is MigrationGuidance`
pub fn is_migration_guidance(_value: &Value) -> bool {
    todo!()
}

/// TS: `isUsageMatcher(value: unknown): value is UsageMatcher`
pub fn is_usage_matcher(_value: &Value) -> bool {
    todo!()
}

/// TS: `validateRegistry(value: unknown, definition: RegistryDefinition<Rule>): Registry<Rule>`
pub fn validate_registry(_value: &Value, _definition: &Value) -> Result<Value, EbbError> {
    todo!()
}
