//! The verdict index of a bundled registry, the counterpart of `src/packed/packed-index.ts`: `build.rs` embeds the
//! fields a lookup needs for every rule, so a whole rule is parsed only when a lookup picks it. The data is
//! validated by `npm run check` before it is built in, so it is not validated again here.

use serde::Deserialize;
use serde_json::Value;

use super::bundled_data::bundled_text;
use crate::errors::{EbbError, EbbErrorCode};
use crate::types::domain::UsageMatcher;

#[derive(Debug, Deserialize)]
pub struct VerdictRule {
    pub purl: String,
    pub ecosystem: String,
    pub vers: String,
    #[serde(rename = "usageScope")]
    pub usage_scope: Option<String>,
    #[serde(rename = "x-usage")]
    pub x_usage: Option<Value>,
    pub usage: Option<Vec<UsageMatcher>>,
    #[serde(rename = "runtimeSupport")]
    pub runtime_support: Option<Value>,
    /// The byte offset and length of the whole rule in the registry text.
    pub span: (usize, usize),
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct VerdictRegistry {
    pub rules: Vec<VerdictRule>,
    pub unmaintained: Vec<Value>,
    pub runtime_support: Vec<Value>,
}

pub(crate) fn internal(error: serde_json::Error) -> EbbError {
    EbbError::plain(EbbErrorCode::Internal, error.to_string())
}

/// `None` when no registry of this name is bundled.
pub fn verdict_registry(ecosystem: &str) -> Option<Result<VerdictRegistry, EbbError>> {
    let text = bundled_text(&format!("verdict/{ecosystem}"))?;
    Some(serde_json::from_str(&text).map_err(internal))
}
