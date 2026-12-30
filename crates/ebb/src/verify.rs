//! Ported from `src/verify.ts`.

use crate::data_bundle::data_bundle_error;
use crate::data_source::{DataSourceOptions, VerifiedDataBundle, verify_data_bundle};
use crate::errors::EbbError;
use crate::registry::validate_registry_v2;
use crate::types::registry::RegistryRule;
use crate::vers::compile::compile_rules_vers;

/// A verified bundle in the current contract, with its rules.
#[derive(Debug)]
pub struct LoadedBundle {
    pub verified: VerifiedDataBundle,
    /// Every rule of the bundle's registries, in manifest order.
    pub rules: Vec<RegistryRule>,
}

/// Loads a signed data bundle: the signature and every digest are checked on the published bytes first.
pub fn load_bundle(
    bytes: &[u8],
    signature_json: &str,
    options: &DataSourceOptions,
) -> Result<LoadedBundle, EbbError> {
    let verified = verify_data_bundle(bytes, signature_json, options)?;
    let mut rules = Vec::new();
    for entry in verified.bundle["manifest"]["files"]
        .as_array()
        .into_iter()
        .flatten()
    {
        if entry["kind"] != "registry" {
            continue;
        }
        let path = entry["path"].as_str().unwrap_or_default();
        let content = verified.bundle["files"]
            .get(path)
            .ok_or_else(|| data_bundle_error(format!("{path} is listed but missing.")))?;
        rules.extend(validate_registry_v2(content)?.rules);
    }
    compile_rules_vers(&rules)?;
    Ok(LoadedBundle { verified, rules })
}

/// Verifies a data bundle and its Sigstore signature offline.
pub fn verify(
    bundle: &[u8],
    signature: Option<&str>,
    options: &DataSourceOptions,
) -> Result<VerifiedDataBundle, EbbError> {
    let Some(signature) = signature.filter(|s| !s.is_empty()) else {
        return Err(EbbError::new(
            crate::errors::EbbErrorCode::DataUpdateFailed,
            "Missing required signature for bundle verification.",
        ));
    };
    verify_data_bundle(bundle, signature, options)
}
