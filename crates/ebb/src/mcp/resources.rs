//! Modules of `src/mcp/resources/`.

pub mod cutoff;
pub mod cutoff_data;
pub mod upcoming;

use super::types::ResourceHandler;
use crate::errors::{EbbError, EbbErrorCode};

pub(crate) fn handler(uri: &str) -> Result<ResourceHandler, EbbError> {
    if uri == "ebb://upcoming" {
        return Ok(Box::new(upcoming::read));
    }
    cutoff::handler(uri).ok_or_else(|| {
        EbbError::new(
            EbbErrorCode::Internal,
            format!("No handler for resource \"{uri}\""),
        )
    })
}
