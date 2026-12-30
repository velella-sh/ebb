//! Stub for `src/conformance/producer.ts`.

use crate::errors::EbbError;
use serde_json::Value;

/// TS: `producerIssues(document: unknown, asOf: string): Promise<ProducerIssue[]>`
pub fn producer_issues(_document: &Value, _as_of: &str) -> Result<Vec<Value>, EbbError> {
    todo!()
}

/// TS: `checkProducer(document: unknown, asOf: string): Promise<string[]>`
pub fn check_producer(_document: &Value, _as_of: &str) -> Result<Vec<String>, EbbError> {
    todo!()
}
