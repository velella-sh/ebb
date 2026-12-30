//! Ported from `src/data-update/types.ts`.

use std::sync::Arc;

use indexmap::IndexMap;
use serde::Serialize;

use super::download::Fetch;
use crate::data_signature::VerifiedSigner;
use crate::data_source::DataSourceOptions;
use crate::errors::{EbbError, EbbErrorCode};

pub const DATA_UPDATE_SCHEMA_VERSION: &str = "ebb.data-update.v1";

/// TypeScript's `DataUpdateError`.
pub fn data_update_error(
    message: impl Into<String>,
    code: EbbErrorCode,
    suggested_step: Option<&str>,
) -> EbbError {
    let message = message.into();
    let full = match suggested_step {
        Some(step) => format!("{message} Suggested next step: {step}"),
        None => message,
    };
    let mut error = EbbError::plain(code, full);
    error.suggested_step = suggested_step.map(str::to_owned);
    error
}

pub(crate) fn update_failed(message: impl Into<String>) -> EbbError {
    data_update_error(message, EbbErrorCode::DataUpdateFailed, None)
}

#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct DataRef {
    pub source: String,
    pub version: String,
}

#[derive(Clone, Copy, Debug, PartialEq, Serialize)]
pub struct RuleCount {
    pub before: Option<usize>,
    pub after: usize,
}

#[derive(Clone, Copy, Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RuleDeltaSummary {
    pub total_before: usize,
    pub total_after: usize,
    pub delta: i64,
}

#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DataUpdateResult {
    pub schema_version: &'static str,
    /// `updated`, `up-to-date`, `downloaded`, `rolled-back` or `update-available`.
    pub status: &'static str,
    pub from: DataRef,
    pub to: DataRef,
    pub created_at: Option<String>,
    pub content_digest: Option<String>,
    pub signer: Option<VerifiedSigner>,
    pub rules: IndexMap<String, RuleCount>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub summary: Option<RuleDeltaSummary>,
    pub cache_directory: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub skipped: Option<bool>,
}

#[derive(Clone, Default)]
pub struct DataUpdateOptions {
    pub source: DataSourceOptions,
    /// Download this exact version to pin it, without making it active.
    pub version: Option<String>,
    pub releases_url: Option<String>,
    pub allow_downgrade: bool,
    /// `stable` (default) or `next`.
    pub channel: Option<String>,
    pub check: bool,
    pub fetch: Option<Arc<Fetch>>,
    pub from: Option<String>,
    pub signature: Option<String>,
    pub delta: Option<String>,
    pub base: Option<String>,
    pub offline: bool,
    pub if_older_than: Option<String>,
    pub lock_timeout_ms: Option<u64>,
}
