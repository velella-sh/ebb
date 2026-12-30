//! Stub for `src/vers/pep440.ts`.
//!
//! Data to port: pep440Scheme.

use crate::errors::EbbError;
use serde_json::Value;

/// TS: `pep440Prerelease(version: string): boolean`
pub fn pep440_prerelease(_version: &str) -> Result<bool, EbbError> {
    todo!()
}

/// TS: `compilePep440(specifier: string)`
pub fn compile_pep440(_specifier: &str) -> Result<Value, EbbError> {
    todo!()
}

/// TS: `pep440Matches(version: string, specifier: string): boolean`
pub fn pep440_matches(_version: &str, _specifier: &str) -> Result<bool, EbbError> {
    todo!()
}
