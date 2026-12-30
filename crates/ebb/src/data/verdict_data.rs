//! The verdict index of a bundled registry, the counterpart of `src/packed/packed-index.ts`: `build.rs` embeds the
//! fields a lookup needs for every rule, so a whole rule is parsed only when a lookup picks it. The data is
//! validated by `npm run check` before it is built in, so it is not validated again here.

use serde::Deserialize;
use serde_json::Value;
use serde_json::value::RawValue;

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
    #[serde(default)]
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

/// The same index read from the registry text itself, for a build that embeds none.
pub fn index_of(text: &str) -> Result<VerdictRegistry, EbbError> {
    #[derive(Deserialize)]
    #[serde(rename_all = "camelCase")]
    struct Document<'a> {
        #[serde(borrow, default)]
        rules: Vec<&'a RawValue>,
        #[serde(default)]
        unmaintained: Vec<Value>,
        #[serde(default)]
        runtime_support: Vec<Value>,
    }
    let document: Document = serde_json::from_str(text).map_err(internal)?;
    let rules = document.rules.into_iter().map(|raw| {
        let mut row: VerdictRule = serde_json::from_str(raw.get())?;
        row.span = (
            raw.get().as_ptr() as usize - text.as_ptr() as usize,
            raw.get().len(),
        );
        Ok(row)
    });
    Ok(VerdictRegistry {
        rules: rules.collect::<Result<_, _>>().map_err(internal)?,
        unmaintained: document.unmaintained,
        runtime_support: document.runtime_support,
    })
}

/// `None` when no registry of this name is bundled.
pub fn verdict_registry(ecosystem: &str) -> Option<Result<VerdictRegistry, EbbError>> {
    if cfg!(target_arch = "wasm32") {
        return Some(index_of(&bundled_text(&format!(
            "registry/{ecosystem}.json"
        ))?));
    }
    let text = bundled_text(&format!("verdict/{ecosystem}"))?;
    Some(serde_json::from_str(&text).map_err(internal))
}
