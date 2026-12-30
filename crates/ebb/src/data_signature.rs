//! Ported from `src/data-signature.ts`.
//!
//! `sigstore-verify` does the cryptography. Around it, this module refuses what TypeScript refuses and leaves out what
//! TypeScript does not check (the SCT and RFC 3161 timestamps), so that both accept the same signature files.
//! Without the `update` feature nothing can be verified, so every signature and root is refused.

use std::sync::{Arc, LazyLock, Mutex, MutexGuard};

use serde::{Deserialize, Serialize};
use serde_json::Value;

use crate::data::bundled_data::bundled_text;
use crate::data_bundle::{DATA_SIGNER_IDENTITY_PATTERN, DATA_SIGNER_ISSUER};
use crate::errors::{EbbError, EbbErrorCode};

#[cfg(feature = "update")]
mod sigstore;
#[cfg(feature = "update")]
pub use sigstore::{refresh_trusted_root, verify_artifact_signature};

/// TypeScript's `DataSignatureError`.
#[derive(Clone, Debug, PartialEq)]
pub struct DataSignatureError(pub String);

impl From<DataSignatureError> for EbbError {
    fn from(error: DataSignatureError) -> Self {
        EbbError::plain(EbbErrorCode::Internal, error.0)
    }
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SignerPolicy {
    pub issuer: String,
    pub identity_pattern: String,
}

impl Default for SignerPolicy {
    fn default() -> Self {
        Self {
            issuer: DATA_SIGNER_ISSUER.to_owned(),
            identity_pattern: DATA_SIGNER_IDENTITY_PATTERN.to_owned(),
        }
    }
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct VerifiedSigner {
    pub identity: String,
    pub issuer: String,
}

static CUSTOM_ROOT: Mutex<Option<Arc<Value>>> = Mutex::new(None);

fn custom_root() -> MutexGuard<'static, Option<Arc<Value>>> {
    CUSTOM_ROOT
        .lock()
        .unwrap_or_else(std::sync::PoisonError::into_inner)
}

/// The refreshed trusted root, else the Sigstore public-good root shipped with the release.
pub fn get_trusted_root() -> Arc<Value> {
    static BUNDLED: LazyLock<Arc<Value>> = LazyLock::new(|| {
        let text = bundled_text("data/sigstore-trusted-root.json").expect("build.rs embeds it");
        Arc::new(serde_json::from_str(&text).expect("the bundled root is JSON"))
    });
    custom_root().clone().unwrap_or_else(|| BUNDLED.clone())
}

/// Node's `Buffer.from(text, "base64")`: skips what is not base64 and stops at padding.
pub(crate) fn base64_decode(text: &str) -> Vec<u8> {
    let mut out = Vec::with_capacity(text.len() / 4 * 3);
    let (mut bits, mut count) = (0u32, 0u32);
    for byte in text.bytes() {
        let value = match byte {
            b'A'..=b'Z' => byte - b'A',
            b'a'..=b'z' => byte - b'a' + 26,
            b'0'..=b'9' => byte - b'0' + 52,
            b'+' | b'-' => 62,
            b'/' | b'_' => 63,
            b'=' => break,
            _ => continue,
        };
        bits = (bits << 6) | u32::from(value);
        count += 6;
        if count >= 8 {
            count -= 8;
            out.push((bits >> count) as u8);
        }
    }
    out
}

pub(crate) fn base64_encode(bytes: &[u8]) -> String {
    const ALPHABET: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut out = String::with_capacity(bytes.len().div_ceil(3) * 4);
    for chunk in bytes.chunks(3) {
        let mut word = [0; 3];
        word[..chunk.len()].copy_from_slice(chunk);
        let word = (u32::from(word[0]) << 16) | (u32::from(word[1]) << 8) | u32::from(word[2]);
        for i in 0..4 {
            if i <= chunk.len() {
                out.push(ALPHABET[(word >> (18 - 6 * i)) as usize & 63] as char);
            } else {
                out.push('=');
            }
        }
    }
    out
}

pub fn reset_trusted_root() {
    *custom_root() = None;
}

#[cfg(not(feature = "update"))]
const NO_VERIFIER: &str =
    "This build of Ebb cannot verify signatures: the `update` feature is off.";

/// Refused: see the module note.
#[cfg(not(feature = "update"))]
pub fn refresh_trusted_root(_root: &Value) -> Result<Arc<Value>, DataSignatureError> {
    Err(DataSignatureError(NO_VERIFIER.to_owned()))
}

/// Refused: see the module note.
#[cfg(not(feature = "update"))]
pub fn verify_artifact_signature(
    _artifact: &[u8],
    _signature_json: &str,
    _policy: Option<&SignerPolicy>,
    _trusted_root: Option<&Value>,
) -> Result<VerifiedSigner, DataSignatureError> {
    Err(DataSignatureError(NO_VERIFIER.to_owned()))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn base64_round_trips_and_skips_noise() {
        for bytes in [&b""[..], b"a", b"ab", b"abc", &[0, 255, 16, 32]] {
            assert_eq!(base64_decode(&base64_encode(bytes)), bytes);
        }
        assert_eq!(base64_encode(b"ab"), "YWI=");
        assert_eq!(base64_decode("YW\nJj"), b"abc");
    }
}
