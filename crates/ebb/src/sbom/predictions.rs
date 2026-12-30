//! Ported from `src/sbom/predictions.ts`.

use serde_json::Value;

use super::model::SbomRelease;
use crate::errors::{EbbError, EbbErrorCode};
use crate::predict::predict_eol;

pub use super::document::{PREDICTION_PROFILE, is_prediction_statement, prediction_statement};

/// The prediction to store for a component: `Some(Some(_))` is the estimate, `Some(None)` means none applies,
/// and `None` that the caller did not ask for predictions.
pub type PredictionWrite = Option<Option<Value>>;

pub fn prediction_for(
    identity: Option<&SbomRelease>,
    custom_data: bool,
    enabled: bool,
) -> Result<PredictionWrite, EbbError> {
    if !enabled {
        return Ok(None);
    }
    let Some(identity) = identity.filter(|_| !custom_data) else {
        return Ok(Some(None));
    };
    match predict_eol(&identity.canonical, &identity.release) {
        Ok(found) => Ok(Some(found)),
        Err(error)
            if matches!(
                error.code,
                EbbErrorCode::InvalidPurl | EbbErrorCode::InvalidVersion
            ) =>
        {
            Ok(Some(None))
        }
        Err(error) => Err(error),
    }
}
