//! Stub for `src/mcp/resources/upcoming.ts`.
//!
//! Types to port: UpcomingResult.
//!
//! Data to port: upcomingResource.

use crate::errors::EbbError;
use serde_json::Value;

/// TS: `loadUpcomingEvents(options?: { asOf?: string | undefined; within?: string | number | undefined; ecosystem?: string | readonly string[] | undefined; }): UpcomingResult`
pub fn load_upcoming_events(_options: Option<&Value>) -> Result<Value, EbbError> {
    todo!()
}
