//! Ported from `src/data-update/verify.ts`.

use std::path::Path;

use serde_json::{Value, json};

use super::cache::write_atomically;
use super::download::{LatestRelease, RELEASE_LOG_FILE};
use super::types::update_failed;
use crate::data_release_log::{extends_release_log, release_log_error, verify_release_log};
use crate::data_source::{
    DataSourceOptions, VerifiedDataBundle, VerifyError, verify_data_artifact, verify_data_bundle,
};
use crate::errors::{EbbError, EbbErrorCode};
use crate::registry::js_string;

const VERIFIED_RELEASE_LOG_FILE: &str = "release-log.verified.json";

/// Checks the signature and the signed version. Any failure refuses the whole download.
pub fn verify_release(
    latest: &LatestRelease,
    bytes: &[u8],
    signature: &str,
    options: &DataSourceOptions,
) -> Result<VerifiedDataBundle, EbbError> {
    let version = &latest.version;
    let verified = verify_data_bundle(bytes, signature, options).map_err(|error| {
        if error.code == EbbErrorCode::DataUnavailable {
            update_failed(format!("Refusing data bundle {version}: {}", error.message))
        } else {
            error
        }
    })?;
    let signed = js_string(verified.bundle["manifest"].get("version"));
    if &signed != version {
        return Err(update_failed(format!(
            "Refusing data bundle {version}: the signed bundle says it is version {signed}."
        )));
    }
    Ok(verified)
}

#[derive(Clone, Debug)]
pub struct AuthenticatedReleaseLog {
    pub text: String,
    pub signature: String,
}

pub fn authenticate_release_log(
    bytes: &[u8],
    signature: &str,
    options: &DataSourceOptions,
) -> Result<AuthenticatedReleaseLog, EbbError> {
    verify_data_artifact(bytes, signature, options, None).map_err(|error| match error {
        VerifyError::Signature(error) => {
            release_log_error(format!("Could not authenticate release log: {}", error.0))
        }
        VerifyError::Other(error) => error,
    })?;
    let text = std::str::from_utf8(bytes)
        .map_err(|_| release_log_error("The authenticated release log is not valid UTF-8."))?;
    verify_release_log(text)?;
    Ok(AuthenticatedReleaseLog {
        text: text.to_owned(),
        signature: signature.to_owned(),
    })
}

/// `None` when the file does not exist.
pub fn read_optional_file(path: &Path) -> Result<Option<Vec<u8>>, EbbError> {
    match std::fs::read(path) {
        Ok(bytes) => Ok(Some(bytes)),
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Err(error) => Err(crate::cache_lock::io_error(error)),
    }
}

pub fn assert_history_continues(
    cache: &str,
    incoming: &AuthenticatedReleaseLog,
    options: &DataSourceOptions,
) -> Result<(), EbbError> {
    let path = Path::new(cache)
        .join("data")
        .join(VERIFIED_RELEASE_LOG_FILE);
    let Some(bytes) = read_optional_file(&path)? else {
        return Ok(());
    };
    let previous: Value = serde_json::from_str(&String::from_utf8_lossy(&bytes)).map_err(|_| {
        release_log_error("The cached verified release log record is not valid JSON.")
    })?;
    let (Some(text), Some(signature)) = (previous["text"].as_str(), previous["signature"].as_str())
    else {
        return Err(release_log_error(
            "The cached verified release log record is incomplete.",
        ));
    };
    let verified = authenticate_release_log(text.as_bytes(), signature, options)?;
    if !extends_release_log(&verified.text, &incoming.text)? {
        return Err(release_log_error(
            "The authenticated release log does not extend the verified cached release log.",
        ));
    }
    Ok(())
}

pub fn write_verified_history(
    cache: &str,
    history: &AuthenticatedReleaseLog,
) -> Result<(), EbbError> {
    let data = Path::new(cache).join("data");
    // The readable log serves existing consumers. Only the authenticated pair is a trust baseline.
    write_atomically(&data.join(RELEASE_LOG_FILE), &history.text)?;
    let pair = json!({ "text": history.text, "signature": history.signature });
    write_atomically(&data.join(VERIFIED_RELEASE_LOG_FILE), pair.to_string())
}
