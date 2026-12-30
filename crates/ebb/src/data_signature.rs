//! Ported from `src/data-signature.ts`, with the primitives `sigstore-verify` re-exports.
//!
//! TypeScript checks the digest, the signature, that a key of the trusted root signed the certificate, and the
//! identity and issuer. It does not check the transparency log, the SCT or the certificate's validity window, so
//! the port does not call `sigstore_verify::verify`, which would refuse what TypeScript accepts.

use std::sync::{Arc, LazyLock, Mutex, MutexGuard};

use regex::Regex;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use sha2::{Digest, Sha256};
use sigstore_verify::crypto::{SigningScheme, VerificationKey, parse_certificate_info};
use sigstore_verify::types::{DerCertificate, SignatureBytes};

use crate::data::bundled_data::bundled_text;
use crate::data_bundle::{DATA_SIGNER_IDENTITY_PATTERN, DATA_SIGNER_ISSUER};
use crate::errors::{EbbError, EbbErrorCode};
use crate::purl::js_trim;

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

/// Validates and stores a new trusted root, given as an object or as JSON text.
pub fn refresh_trusted_root(root: &Value) -> Result<Arc<Value>, DataSignatureError> {
    let fail = |reason: &str| DataSignatureError(format!("Cannot refresh trusted root: {reason}"));
    let parsed = match root {
        Value::String(text) => {
            serde_json::from_str(text).map_err(|_| fail("invalid JSON string."))?
        }
        root => root.clone(),
    };
    let authorities = parsed
        .get("certificateAuthorities")
        .and_then(Value::as_array)
        .filter(|a| !a.is_empty())
        .ok_or_else(|| fail("missing or empty certificateAuthorities."))?;
    if !authority_certificates(authorities)
        .any(|der| !der.is_empty() && parse_certificate_info(&certificate(der.clone())).is_ok())
    {
        return Err(fail(
            "no valid X.509 certificate found in certificate authorities.",
        ));
    }
    let parsed = Arc::new(parsed);
    *custom_root() = Some(parsed.clone());
    Ok(parsed)
}

pub fn reset_trusted_root() {
    *custom_root() = None;
}

fn certificate(der: Vec<u8>) -> DerCertificate {
    DerCertificate::new(der)
}

fn authority_certificates(authorities: &[Value]) -> impl Iterator<Item = Vec<u8>> {
    authorities
        .iter()
        .filter_map(|ca| ca["certChain"]["certificates"].as_array())
        .flatten()
        .filter_map(|item| item["rawBytes"].as_str())
        .map(base64_decode)
}

struct Der<'a> {
    contents: &'a [u8],
    whole: &'a [u8],
    rest: &'a [u8],
}

/// One DER element.
fn der_element(input: &[u8]) -> Option<Der<'_>> {
    let (_, rest) = input.split_first()?;
    let (&first, mut rest) = rest.split_first()?;
    let mut length = usize::from(first);
    if first & 0x80 != 0 {
        let count = usize::from(first & 0x7f);
        if count == 0 || count > 4 || count > rest.len() {
            return None;
        }
        length = rest[..count]
            .iter()
            .fold(0, |total, byte| (total << 8) | usize::from(*byte));
        rest = &rest[count..];
    }
    if length > rest.len() {
        return None;
    }
    let header = input.len() - rest.len();
    Some(Der {
        contents: &rest[..length],
        whole: &input[..header + length],
        rest: &rest[length..],
    })
}

/// Whether the certificate's signature verifies with the key of `authority`.
fn signed_by(cert: &[u8], authority: &[u8]) -> Option<bool> {
    let body = der_element(cert)?.contents;
    let signed = der_element(body)?;
    let algorithm = der_element(signed.rest)?;
    let signature = der_element(algorithm.rest)?.contents;
    let oid = der_element(algorithm.contents)?.contents;
    let signed = signed.whole;
    let key = parse_certificate_info(&certificate(authority.to_vec()))
        .ok()?
        .public_key;
    // ecdsa-with-SHA256 and -SHA384 (1.2.840.10045.4.3.n), on either curve.
    let schemes = match oid {
        [0x2a, 0x86, 0x48, 0xce, 0x3d, 0x04, 0x03, 0x02] => [
            SigningScheme::EcdsaP256Sha256,
            SigningScheme::EcdsaP384Sha256,
        ],
        [0x2a, 0x86, 0x48, 0xce, 0x3d, 0x04, 0x03, 0x03] => [
            SigningScheme::EcdsaP384Sha384,
            SigningScheme::EcdsaP256Sha384,
        ],
        _ => return Some(false),
    };
    let signature = SignatureBytes::from_bytes(signature.get(1..)?);
    Some(schemes.into_iter().any(|scheme| {
        VerificationKey::from_spki_with_scheme(&key, scheme)
            .is_ok_and(|key| key.verify(signed, &signature).is_ok())
    }))
}

fn extract_identity(san: &str) -> &str {
    let first = san.split(',').next().unwrap_or_default();
    js_trim(first.split_once(':').map_or(first, |(_, value)| value))
}

/// The Sigstore issuer extension, OID 1.3.6.1.4.1.57264.1.1.
fn extract_oidc_issuer(cert: &[u8]) -> String {
    const OID: [u8; 12] = [
        0x06, 0x0a, 0x2b, 0x06, 0x01, 0x04, 0x01, 0x83, 0xbf, 0x30, 0x01, 0x01,
    ];
    let Some(found) = cert.windows(OID.len()).position(|window| window == OID) else {
        return String::new();
    };
    let at = |i: usize| cert.get(i).copied();
    let mut pos = found + OID.len();
    if at(pos) == Some(0x01) && at(pos + 1) == Some(0x01) {
        pos += 3;
    }
    if at(pos) != Some(0x04) {
        return String::new();
    }
    let mut length = usize::from(at(pos + 1).unwrap_or(0));
    pos += 2;
    if length & 0x80 != 0 {
        let count = length & 0x7f;
        length = 0;
        for _ in 0..count {
            length = (length << 8) | usize::from(at(pos).unwrap_or(0));
            pos += 1;
        }
    }
    if matches!(at(pos), Some(0x0c | 0x13 | 0x16)) {
        length = usize::from(at(pos + 1).unwrap_or(0));
        pos += 2;
    }
    let start = pos.min(cert.len());
    let end = pos.saturating_add(length).min(cert.len());
    String::from_utf8_lossy(&cert[start..end]).into_owned()
}

fn truthy(value: &Value) -> bool {
    match value {
        Value::Null => false,
        Value::Bool(flag) => *flag,
        Value::Number(number) => number.as_f64() != Some(0.0),
        Value::String(text) => !text.is_empty(),
        Value::Array(_) | Value::Object(_) => true,
    }
}

/// Verifies, offline, that `artifact` was signed by the signer the policy names.
pub fn verify_artifact_signature(
    artifact: &[u8],
    signature_json: &str,
    policy: Option<&SignerPolicy>,
    trusted_root: Option<&Value>,
) -> Result<VerifiedSigner, DataSignatureError> {
    let fail = |message: &str| DataSignatureError(message.to_owned());
    let unverified =
        |reason: String| DataSignatureError(format!("The signature did not verify: {reason}"));
    let parsed: Value = serde_json::from_str(signature_json)
        .map_err(|_| fail("The signature file is not valid JSON."))?;
    let material = &parsed["verificationMaterial"];
    let message = &parsed["messageSignature"];
    let complete = [
        &parsed["mediaType"],
        material,
        &material["certificate"],
        &material["certificate"]["rawBytes"],
        message,
        &message["messageDigest"],
        &message["messageDigest"]["digest"],
        &message["signature"],
    ]
    .into_iter()
    .all(truthy)
        && material["tlogEntries"]
            .as_array()
            .is_some_and(|entries| !entries.is_empty());
    if !complete {
        return Err(fail(
            "The signature file is not a Sigstore bundle: missing required bundle structure",
        ));
    }
    let text = |value: &Value| value.as_str().unwrap_or_default().to_owned();

    let der = base64_decode(&text(&material["certificate"]["rawBytes"]));
    let info = parse_certificate_info(&certificate(der.clone()))
        .map_err(|error| unverified(format!("invalid certificate: {error}")))?;

    if Sha256::digest(artifact).as_slice()
        != base64_decode(&text(&message["messageDigest"]["digest"]))
    {
        return Err(unverified("digest mismatch".to_owned()));
    }

    let signature = SignatureBytes::from_bytes(&base64_decode(&text(&message["signature"])));
    // shortcut: Fulcio leaf keys are P-256. A P-384 key would be tried with SHA-256, as Node does.
    let valid = [
        SigningScheme::EcdsaP256Sha256,
        SigningScheme::EcdsaP384Sha256,
    ]
    .into_iter()
    .any(|scheme| {
        VerificationKey::from_spki_with_scheme(&info.public_key, scheme)
            .is_ok_and(|key| key.verify(artifact, &signature).is_ok())
    });
    if !valid {
        // TypeScript catches its own error here and prefixes it again.
        return Err(unverified(
            "The signature did not verify: cryptographic signature check failed".to_owned(),
        ));
    }

    let default_root;
    let root = match trusted_root {
        Some(root) => root,
        None => {
            default_root = get_trusted_root();
            &default_root
        }
    };
    let signed_by_root = root["certificateAuthorities"]
        .as_array()
        .is_some_and(|authorities| {
            authority_certificates(authorities).any(|ca| signed_by(&der, &ca) == Some(true))
        });
    if !signed_by_root {
        return Err(unverified(
            "certificate was not signed by a trusted root CA".to_owned(),
        ));
    }

    let san = info
        .identity
        .map(|name| name.as_str().to_owned())
        .unwrap_or_default();
    // Node prints a SAN as `URI:https://…`; the parsed value has no prefix to strip.
    let identity = extract_identity(&format!("URI:{san}")).to_owned();
    let issuer = extract_oidc_issuer(&der);
    let policy = policy.cloned().unwrap_or_default();
    let pattern = Regex::new(&policy.identity_pattern)
        .map_err(|error| DataSignatureError(error.to_string()))?;
    if !pattern.is_match(&identity) {
        return Err(unverified(format!(
            "identity \"{identity}\" does not match policy pattern \"{}\"",
            policy.identity_pattern
        )));
    }
    if issuer != policy.issuer {
        return Err(unverified(format!(
            "issuer \"{issuer}\" does not match policy issuer \"{}\"",
            policy.issuer
        )));
    }
    Ok(VerifiedSigner { identity, issuer })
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
