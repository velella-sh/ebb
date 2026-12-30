//! Ported from `src/cli/commands/verify.ts`.

use std::path::Path;

use serde_json::{Map, Value, json};

use crate::cache_paths::default_cache_directory;
use crate::cli::context::{CommandContext, OutputFormat};
use crate::cli::errors::CliErrorOptions;
use crate::cli::format::{present, show};
use crate::cli::read_file;
use crate::data_signature::verify_artifact_signature;
use crate::data_source::{BUNDLE_FILE, DataSourceOptions};
use crate::data_update::delta::{
    DATA_DELTA_SCHEMA_VERSION, LARGE_DELTA_MEMORY_BYTES, check_delta_target_signature,
    delta_base_matches, parse_data_delta, reconstruct_data_delta,
};
use crate::data_update::types::update_failed;
use crate::errors::{EbbError, EbbErrorCode};
use crate::validate::discover::resolve;
use crate::verify::verify;

fn missing(context: &mut CommandContext<'_>, message: String) -> u8 {
    context.input_error(
        EbbErrorCode::PackageFileNotFound,
        message,
        Some("Pass a readable file or provide input on stdin."),
    )
}

fn failed(context: &mut CommandContext<'_>, error: &EbbError, file: &str, remedy: &str) -> u8 {
    let mut legacy = Map::new();
    legacy.insert("file".to_owned(), file.into());
    let about = format!("Verification failed for {file}");
    let options = CliErrorOptions {
        json: context.json,
        exit: Some(2),
        context: Some(&about),
        remedy: Some(remedy),
        legacy_fields: Some(legacy),
    };
    context.report(error, options)
}

/// The cached bundle a delta or a bare `verify` falls back to.
fn active_bundle() -> std::path::PathBuf {
    Path::new(&default_cache_directory())
        .join("current")
        .join(BUNDLE_FILE)
}

fn line(label: &str, value: &Value) -> String {
    format!("{label}: {}\n", show(value))
}

/// The verified delta, applied to its base: the JSON answer and the text one.
fn delta_report(
    delta: &Value,
    file: &str,
    signature: &str,
    base: Option<&str>,
    cwd: &Path,
) -> Result<(Value, String), EbbError> {
    let base = match base {
        Some(base) => Some(read_file(
            &resolve(cwd, Path::new(base)).display().to_string(),
        )?),
        None => {
            let active = active_bundle();
            let candidate = active
                .exists()
                .then(|| read_file(&active.display().to_string()));
            candidate
                .transpose()?
                .filter(|bytes| delta_base_matches(delta, bytes))
        }
    };
    let Some(base) = base else {
        return Err(update_failed(
            "Verify a delta with --base <bundle> or an active cached base.",
        ));
    };
    if !delta_base_matches(delta, &base) {
        return Err(update_failed(
            "The base bundle does not match the delta base identity.",
        ));
    }
    let target = reconstruct_data_delta(delta, &base, LARGE_DELTA_MEMORY_BYTES)?;
    check_delta_target_signature(delta, signature.as_bytes(), None)?;
    let target = verify(&target, Some(signature), &DataSourceOptions::default())?;
    let manifest = &target.bundle["manifest"];
    let base_version = &delta["manifest"]["base"]["version"];
    let files = manifest["files"].as_array().map_or(0, Vec::len);
    let answer = json!({
        "ok": true,
        "file": file,
        "status": "valid",
        "type": "delta",
        "version": manifest["version"],
        "baseVersion": base_version,
        "schemaVersion": manifest["schemaVersion"],
        "sequence": manifest["sequence"],
        "ecosystem": manifest["ecosystem"],
        "contentDigest": manifest["contentDigest"],
        "files": files,
        "signer": { "identity": target.signer.identity, "issuer": target.signer.issuer },
    });
    let text = format!(
        "Verified: {file}\nStatus: valid\nType: delta\nSigner: {}\nIssuer: {}\nVersion: {} ({})\n{}{}{}Files: {files}\n",
        target.signer.identity,
        target.signer.issuer,
        show(&manifest["version"]),
        show(&manifest["schemaVersion"]),
        line("Base", base_version),
        line("Sequence", &manifest["sequence"]),
        line("Digest", &manifest["contentDigest"]),
    );
    Ok((answer, text))
}

/// A signed bundle, or any other signed file.
fn report(bytes: &[u8], file: &str, signature: &str) -> Result<(Value, String), EbbError> {
    let options = DataSourceOptions::default();
    let (bundle, signer) = match verify(bytes, Some(signature), &options) {
        Ok(verified) => (Some(verified.bundle), verified.signer),
        Err(error) => {
            let other_file = [
                "not valid JSON",
                "must have a manifest",
                "Unsupported bundle format",
            ]
            .iter()
            .any(|sign| error.message.contains(sign));
            if !other_file {
                return Err(error);
            }
            (
                None,
                verify_artifact_signature(bytes, signature, None, None)?,
            )
        }
    };
    let signed = json!({ "identity": signer.identity, "issuer": signer.issuer });
    let mut text = format!(
        "Verified: {file}\nStatus: valid\nSigner: {}\nIssuer: {}\n",
        signer.identity, signer.issuer
    );
    let Some(bundle) = bundle else {
        let answer = json!({
            "ok": true, "file": file, "status": "valid", "type": "artifact", "signer": signed,
        });
        return Ok((answer, text));
    };
    let manifest = &bundle["manifest"];
    let files = manifest["files"].as_array().map_or(0, Vec::len);
    let answer = json!({
        "ok": true,
        "file": file,
        "status": "valid",
        "version": manifest["version"],
        "schemaVersion": manifest["schemaVersion"],
        "sequence": manifest["sequence"],
        "ecosystem": manifest["ecosystem"],
        "contentDigest": manifest["contentDigest"],
        "files": files,
        "signer": signed,
    });
    text.push_str(&format!(
        "Version: {} ({})\n",
        show(&manifest["version"]),
        show(&manifest["schemaVersion"])
    ));
    text.push_str(&line("Sequence", &manifest["sequence"]));
    if present(&manifest["ecosystem"]).is_some() {
        text.push_str(&line("Ecosystem", &manifest["ecosystem"]));
    }
    text.push_str(&line("Digest", &manifest["contentDigest"]));
    text.push_str(&format!("Files: {files}\n"));
    Ok((answer, text))
}

pub fn run_verify(context: &mut CommandContext<'_>) -> Result<u8, EbbError> {
    let cached = active_bundle();
    let file = context
        .positional(1)
        .or_else(|| cached.exists().then(|| cached.display().to_string()));
    let Some(file) = file else {
        return Ok(context.input_error(
            EbbErrorCode::PackageFileNotFound,
            "Missing file argument.",
            Some("Usage: ebb verify <file> [--signature <sig-file>]"),
        ));
    };
    let cwd = std::env::current_dir()?;
    let path = resolve(&cwd, Path::new(&file));
    let Ok(bytes) = std::fs::read(&path) else {
        let message = format!("Bundle file not found: {}", path.display());
        return Ok(missing(context, message));
    };

    let mut delta = None;
    let candidate: Option<Value> = serde_json::from_str(&String::from_utf8_lossy(&bytes)).ok();
    if candidate.is_some_and(|found| {
        found["schemaVersion"] == DATA_DELTA_SCHEMA_VERSION
            || found["manifest"]["schemaVersion"] == DATA_DELTA_SCHEMA_VERSION
    }) {
        match parse_data_delta(&bytes, LARGE_DELTA_MEMORY_BYTES) {
            Ok(parsed) => delta = Some(parsed),
            Err(error) => {
                let remedy = "Check the delta manifest and its base identity.";
                return Ok(failed(context, &error, &file, remedy));
            }
        }
    }
    let named = context
        .values
        .signature
        .as_deref()
        .filter(|s| !s.is_empty());
    let signature_path = match (named, &delta) {
        (Some(named), _) => resolve(&cwd, Path::new(named)),
        (None, Some(delta)) => path
            .parent()
            .unwrap_or(Path::new("/"))
            .join(show(&delta["manifest"]["target"]["signature"]["name"])),
        (None, None) => format!("{}.sigstore.json", path.display()).into(),
    };
    let Ok(signature) = std::fs::read(&signature_path) else {
        let message = format!("Signature file not found: {}", signature_path.display());
        return Ok(missing(context, message));
    };
    let signature = String::from_utf8_lossy(&signature);

    let checked = match &delta {
        Some(delta) => {
            let base = context.values.base.clone();
            delta_report(delta, &file, &signature, base.as_deref(), &cwd)
        }
        None => report(&bytes, &file, &signature),
    };
    match checked {
        Ok((answer, text)) => {
            if context.format == OutputFormat::Json {
                context.out_json(&answer);
            } else {
                context.out(&text);
            }
            Ok(0)
        }
        Err(error) => {
            let remedy = "Check that the signature matches the input file and comes from the expected signer.";
            Ok(failed(context, &error, &file, remedy))
        }
    }
}
