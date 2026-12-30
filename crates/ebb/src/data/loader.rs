//! Stub for `src/data/loader.ts`.
//!
//! Types to port: DataLoader, FetchLoaderOptions.

use crate::errors::EbbError;
use serde_json::Value;

/// TS: `createFetchLoader(options: FetchLoaderOptions = {}): DataLoader`
pub fn create_fetch_loader(_options: Option<&Value>) -> Result<Value, EbbError> {
    todo!()
}

/// TS: `createJsonLoader(dataMap: Record<string, unknown>): DataLoader`
pub fn create_json_loader(_data_map: &Value) -> Result<Value, EbbError> {
    todo!()
}
