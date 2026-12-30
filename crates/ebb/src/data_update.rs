//! Stub for `src/data-update.ts`.
//!
//! Data to port: updateData.

pub mod apply;
pub mod cache;
pub mod delta;
pub mod download;
pub mod osv_lines;
pub mod rule_output;
pub mod runtime_support;
pub mod types;
pub mod unmaintained;
pub mod unpatched;
pub mod verify;

use crate::errors::EbbError;
use serde_json::Value;

/// TS: `update(options: DataUpdateOptions = {}): Promise<DataUpdateResult>`
pub fn update(_options: Option<&Value>) -> Result<Value, EbbError> {
    todo!()
}
