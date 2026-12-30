//! Ported from `src/data/bundled-loader.ts`.

use std::sync::Arc;

use super::loader::DataLoader;
use crate::data_source::{DataSourceOptions, resolve_active_data_sync};
use crate::errors::EbbError;

/// A loader over the data embedded in this release.
pub fn create_bundled_loader() -> Result<Arc<dyn DataLoader>, EbbError> {
    let data = resolve_active_data_sync(&DataSourceOptions {
        pinned_version: Some("bundled".to_owned()),
        ..DataSourceOptions::default()
    })?;
    Ok(Arc::new(data))
}
