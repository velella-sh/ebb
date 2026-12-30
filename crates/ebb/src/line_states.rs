//! Stub for `src/line-states.ts`.
//!
//! Types to port: LineState, ReleaseLineState.

use crate::errors::EbbError;
use serde_json::Value;

/// TS: `releaseLineOf(version: string): string | undefined`
pub fn release_line_of(_version: &str) -> Result<Option<String>, EbbError> {
    todo!()
}

/// TS: `checkLineState(rows: readonly ReleaseLineState[] | undefined, purl: string | undefined, version: string, asOf?: string): { lineState?: ReleaseLineState }`
pub fn check_line_state(
    _rows: Option<&[Value]>,
    _purl: Option<&str>,
    _version: &str,
    _as_of: Option<&str>,
) -> Result<Value, EbbError> {
    todo!()
}
