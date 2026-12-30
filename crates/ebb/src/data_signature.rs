//! Stub for `src/data-signature.ts`.
//!
//! Types to port: DataSignatureError (an error: use EbbError or a local type), SignerPolicy, VerifiedSigner, TrustedRootCertificateAuthority, TrustedRoot.
//!
//! Data to port: TrustedRoot.

use crate::errors::EbbError;
use serde_json::Value;

/// TS: `getTrustedRoot(): TrustedRoot`
pub fn get_trusted_root() -> Result<Value, EbbError> {
    todo!()
}

/// TS: `refreshTrustedRoot(root: TrustedRoot | string | Uint8Array): TrustedRoot`
pub fn refresh_trusted_root(_root: &Value) -> Result<Value, EbbError> {
    todo!()
}

/// TS: `resetTrustedRoot(): void`
pub fn reset_trusted_root() -> Result<(), EbbError> {
    todo!()
}

/// TS: `verifyArtifactSignature(artifact: Uint8Array | string, signatureJson: string | Uint8Array, policy: SignerPolicy = DATA_SIGNER, trustedRoot: TrustedRoot = getTrustedRoot()): VerifiedSigner`
pub fn verify_artifact_signature(
    _artifact: &Value,
    _signature_json: &Value,
    _policy: Option<&Value>,
    _trusted_root: Option<&Value>,
) -> Result<Value, EbbError> {
    todo!()
}
