//! Stub for `src/as-of.ts`.
//!
//! Types to port: AsOfOptions, AsOfClient.

use crate::errors::EbbError;
use serde_json::Value;

/// TS: `asOf(date: string, options?: AsOfOptions): AsOfClient`
pub fn as_of(_date: &str, _options: Option<&Value>) -> Result<Value, EbbError> {
    todo!()
}

/// TS: `applyAsOf(result: Scan, asOfDate: string, rules?: readonly RegistryV2Rule[] | Promise<readonly RegistryV2Rule[]>): Promise<Scan & { asOf: string }>`
pub fn apply_as_of(
    _result: &Value,
    _as_of_date: &str,
    _rules: Option<&Value>,
) -> Result<Value, EbbError> {
    todo!()
}
