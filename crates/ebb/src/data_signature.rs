//! Ported from `src/data-signature.ts`.
//!
//! `sigstore-verify` does the cryptography. Around it, this module refuses what TypeScript refuses and leaves out what
//! TypeScript does not check (the SCT and RFC 3161 timestamps), so that both accept the same signature files.

use std::collections::HashSet;
use std::sync::{Arc, LazyLock, Mutex, MutexGuard};

use regex::Regex;
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use sigstore_verify::crypto::{KeyAlgorithm, VerificationKey, parse_certificate_info};
use sigstore_verify::trust_root::{CertificateAuthority, TransparencyLog, TrustedRoot};
use sigstore_verify::types::{Bundle, DerCertificate, DerPublicKey};
use sigstore_verify::{CertificateError, Error, TransparencyLogError, VerificationPolicy};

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

const BUNDLE_MEDIA_TYPES: [&str; 4] = [
    "application/vnd.dev.sigstore.bundle.v0.3+json",
    "application/vnd.dev.sigstore.bundle+json;version=0.3",
    "application/vnd.dev.sigstore.bundle+json;version=0.2",
    "application/vnd.dev.sigstore.bundle+json;version=0.1",
];

/// Canonical base64 only, so that no two readers see different bytes in one signature file.
fn canonical_base64(value: &Value) -> Option<Vec<u8>> {
    let text = value.as_str()?;
    let bytes = base64_decode(text);
    (base64_encode(&bytes) == text).then_some(bytes)
}

/// Whether TypeScript would read this entry; `sigstore-verify` also takes other spellings and skips absent proofs.
fn well_formed(entry: &Value) -> bool {
    static NUMBER: LazyLock<Regex> =
        LazyLock::new(|| Regex::new(r"^(?:0|[1-9][0-9]{0,14})$").expect("a valid pattern"));
    static CHECKPOINT: LazyLock<Regex> = LazyLock::new(|| {
        Regex::new(concat!(
            r"^[^\n]+\n[0-9]{1,15}\n[A-Za-z0-9+/]{43}=\n(?:[^\n]+\n)*",
            r"\n(?:\x{2014} [!-~]+ [A-Za-z0-9+/]+={0,2}\n)+$"
        ))
        .expect("a valid pattern")
    });
    let matches =
        |pattern: &Regex, value: &Value| value.as_str().is_some_and(|t| pattern.is_match(t));
    let hash = |value: &Value| canonical_base64(value).is_some_and(|bytes| bytes.len() == 32);
    let proof = &entry["inclusionProof"];
    canonical_base64(&entry["canonicalizedBody"]).is_some()
        && canonical_base64(&entry["inclusionPromise"]["signedEntryTimestamp"]).is_some()
        && hash(&entry["logId"]["keyId"])
        && hash(&proof["rootHash"])
        && proof["hashes"]
            .as_array()
            .is_some_and(|hashes| hashes.iter().all(hash))
        && [
            &entry["logIndex"],
            &entry["integratedTime"],
            &proof["logIndex"],
            &proof["treeSize"],
        ]
        .into_iter()
        .all(|number| matches(&NUMBER, number))
        && matches(&CHECKPOINT, &proof["checkpoint"]["envelope"])
}

/// The logs and authorities of the root that can be used. An unusable one is skipped, as in TypeScript, where
/// `sigstore-verify` refuses the whole root.
fn usable_root(root: &Value) -> Result<TrustedRoot, serde_json::Error> {
    let items = |key: &str| root[key].as_array().into_iter().flatten();
    let bytes = |item: &Value| item["rawBytes"].as_str().map(base64_decode);
    let mut seen = HashSet::new();
    let logs: Vec<Value> = items("tlogs")
        .filter_map(|log| {
            let id = canonical_base64(&log["logId"]["keyId"]).filter(|id| id.len() == 32)?;
            if !seen.insert(id) {
                return None;
            }
            let key = bytes(&log["publicKey"])?;
            VerificationKey::from_spki(&DerPublicKey::new(key.clone())).ok()?;
            Some(json!({
                "baseUrl": "",
                "hashAlgorithm": "SHA2_256",
                "logId": log["logId"],
                "publicKey": {
                    "rawBytes": base64_encode(&key),
                    "keyDetails": "",
                    "validFor": log["publicKey"]["validFor"],
                },
            }))
        })
        .filter(|log| TransparencyLog::deserialize(log).is_ok())
        .collect();
    let authorities: Vec<Value> = items("certificateAuthorities")
        .filter_map(|authority| {
            let certificates: Vec<Value> = authority_certificates(std::slice::from_ref(authority))
                .filter(|der| parse_certificate_info(&certificate(der.clone())).is_ok())
                .map(|der| json!({ "rawBytes": base64_encode(&der) }))
                .collect();
            (!certificates.is_empty()).then(|| {
                json!({
                    "uri": "",
                    "certChain": { "certificates": certificates },
                    "validFor": authority["validFor"],
                })
            })
        })
        .filter(|authority| CertificateAuthority::deserialize(authority).is_ok())
        .collect();
    serde_json::from_value(json!({
        "mediaType": "",
        "tlogs": logs,
        "certificateAuthorities": authorities,
    }))
}

/// TypeScript's words for a failure of `sigstore-verify`.
fn reason(error: &Error) -> String {
    use TransparencyLogError as Log;
    match error {
        // TypeScript catches its own error here and prefixes it again.
        Error::SignatureInvalid { .. } => {
            "The signature did not verify: cryptographic signature check failed"
        }
        Error::TransparencyLog(Log::UnknownLog { .. } | Log::LogKeyNotValidAt { .. }) => {
            "transparency log entry is not from a trusted log"
        }
        Error::TransparencyLog(Log::InclusionPromise(_)) => {
            "transparency log entry is not signed by the log"
        }
        Error::TransparencyLog(Log::IntegratedTimeInFuture { .. }) => {
            "transparency log entry is from the future"
        }
        Error::TransparencyLog(
            Log::InclusionProof(_) | Log::Checkpoint(_) | Log::CheckpointRootMismatch { .. },
        )
        | Error::Bundle(_) => "transparency log inclusion proof is not valid",
        Error::TransparencyLog(Log::EntryMismatch(_) | Log::MalformedEntry(_)) => {
            "transparency log entry is for another signature"
        }
        Error::TransparencyLog(Log::IntegratedTimeOutsideCertificate { .. })
        | Error::Certificate(
            CertificateError::NotYetValid { .. } | CertificateError::Expired { .. },
        ) => "certificate was not valid when the signature was logged",
        Error::Certificate(_) => "certificate was not signed by a trusted root CA",
        other => return other.to_string(),
    }
    .to_owned()
}

/// Verifies, offline, that `artifact` was signed by the signer the policy names: the signature itself; that every
/// transparency-log entry is signed by a log of the trusted root, included in it, and records this artifact, signature
/// and certificate; that the certificate and the authority that issued it were valid at the time the log recorded; and
/// the certificate identity and issuer.
///
/// Not checked: the certificate's signed certificate timestamp (SCT), because the log entry already makes the
/// certificate public, and RFC 3161 timestamps, because the time comes from the log.
///
/// shortcut: Rekor v2 entries (hashedrekord 0.0.2) are refused, as in TypeScript. They need the RFC 3161 timestamps;
/// allow them in both before data releases are signed through Rekor v2.
pub fn verify_artifact_signature(
    artifact: &[u8],
    signature_json: &str,
    policy: Option<&SignerPolicy>,
    trusted_root: Option<&Value>,
) -> Result<VerifiedSigner, DataSignatureError> {
    let unverified =
        |reason: String| DataSignatureError(format!("The signature did not verify: {reason}"));
    let foreign = || {
        DataSignatureError(
            "The signature file is not a Sigstore bundle: missing required bundle structure"
                .to_owned(),
        )
    };
    let parsed: Value = serde_json::from_str(signature_json)
        .map_err(|_| DataSignatureError("The signature file is not valid JSON.".to_owned()))?;
    let material = &parsed["verificationMaterial"];
    let message = &parsed["messageSignature"];
    let bytes = |value: &Value| {
        canonical_base64(value)
            .filter(|bytes| !bytes.is_empty())
            .ok_or_else(foreign)
    };
    let der = bytes(&material["certificate"]["rawBytes"])?;
    let digest = bytes(&message["messageDigest"]["digest"])?;
    bytes(&message["signature"])?;
    let entries = material["tlogEntries"]
        .as_array()
        .filter(|entries| !entries.is_empty())
        .ok_or_else(foreign)?;
    if !BUNDLE_MEDIA_TYPES
        .into_iter()
        .any(|known| parsed["mediaType"] == known)
    {
        return Err(foreign());
    }

    let info = parse_certificate_info(&certificate(der.clone()))
        .map_err(|error| unverified(format!("invalid certificate: {error}")))?;
    // shortcut: P-256 keys only, which is what Cosign makes; allow others when a release is signed with one.
    if info.key_algorithm != KeyAlgorithm::EcdsaP256 {
        return Err(unverified("certificate key is not P-256".to_owned()));
    }
    if Sha256::digest(artifact).as_slice() != digest {
        return Err(unverified("digest mismatch".to_owned()));
    }
    for entry in entries {
        let kind = &entry["kindVersion"];
        if kind["kind"] != "hashedrekord" || kind["version"] != "0.0.1" {
            return Err(unverified(
                "transparency log entry is not of a supported type".to_owned(),
            ));
        }
        if !well_formed(entry) {
            return Err(unverified("transparency log entry is malformed".to_owned()));
        }
    }

    // Only the parts TypeScript reads.
    let bundle: Bundle = serde_json::from_value(json!({
        "mediaType": parsed["mediaType"],
        "verificationMaterial": {
            "certificate": { "rawBytes": material["certificate"]["rawBytes"] },
            "tlogEntries": entries,
        },
        "messageSignature": { "signature": message["signature"] },
    }))
    .map_err(|_| unverified("transparency log entry is malformed".to_owned()))?;
    let default_root;
    let root = match trusted_root {
        Some(root) => root,
        None => {
            default_root = get_trusted_root();
            &default_root
        }
    };
    let root = usable_root(root).map_err(|error| unverified(error.to_string()))?;
    let checks = VerificationPolicy::any_identity().skip_sct();
    sigstore_verify::verify(artifact, &bundle, &checks, &root)
        .map_err(|error| unverified(reason(&error)))?;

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
