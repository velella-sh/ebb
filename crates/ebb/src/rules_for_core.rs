//! Stub for `src/rules-for-core.ts`.
//!
//! Types to port: Rule, RuleEvent, RulesForOptions, RulesForError (an error: use EbbError or a local type).

use crate::errors::EbbError;
use serde_json::Value;

/// TS: `rulesFor(purl: string, options?: RulesForOptions): Rule[]`
pub fn rules_for(_purl: &str, _options: Option<&Value>) -> Result<Vec<Value>, EbbError> {
    todo!()
}
