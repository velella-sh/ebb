//! Stub for `src/conformance/cli.ts`.

use crate::errors::EbbError;
use serde_json::Value;

/// TS: `runConformance(args: string[], io: { stdout: { write(text: string): unknown }; stderr: { write(text: string): unknown } }): Promise<number>`
pub fn run_conformance(_args: &[String], _io: &Value) -> Result<f64, EbbError> {
    todo!()
}
