//! Stub for `src/data-status.ts`.
//!
//! Types to port: DataStatusOptions, DataStatus.
//!
//! Data to port: DATA_STATUS_SCHEMA_VERSION, STALE_AFTER_DAYS.

use crate::errors::EbbError;
use serde_json::Value;

/// TS: `dataInfoFrom(data: ActiveData, now: Date = new Date(), maxAgeDays?: number): DataInfo`
pub fn data_info_from(
    _data: &Value,
    _now: Option<std::time::SystemTime>,
    _max_age_days: Option<f64>,
) -> Result<crate::types::domain::DataInfo, EbbError> {
    todo!()
}

/// TS: `dataStatusFrom(data: ActiveData, now: Date = new Date(), cacheDirectory: string = defaultCacheDirectory(), maxAgeDays?: number): DataStatus`
pub fn data_status_from(
    _data: &Value,
    _now: Option<std::time::SystemTime>,
    _cache_directory: Option<&str>,
    _max_age_days: Option<f64>,
) -> Result<Value, EbbError> {
    todo!()
}

/// TS: `dataStatus(options?: DataStatusOptions | Date): DataStatus`
pub fn data_status(_options: Option<&Value>) -> Result<Value, EbbError> {
    todo!()
}

/// TS: `getDataStatus(now: Date = new Date()): Promise<DataStatus>`
pub fn get_data_status(_now: Option<std::time::SystemTime>) -> Result<Value, EbbError> {
    todo!()
}
