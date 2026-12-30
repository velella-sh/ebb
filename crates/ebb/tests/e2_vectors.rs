//! The `distribution` and `incremental-data-updates` vectors of package E2, unmodified, with the decisions of
//! `conformance/adapters/distribution-js.ts` and the gate's registry and published-bundle checks.

use std::path::Path;
use std::sync::Arc;

use serde_json::{Value, json};
use velella_ebb::data::bundled_loader::create_bundled_loader;
use velella_ebb::data::load::BUNDLED_ECOSYSTEMS;
use velella_ebb::data_bundle::{
    RollbackCheckTarget, SUPPORTED_BUNDLE_SCHEMA_VERSIONS, check_rollback_guard, sha256_hex,
};
use velella_ebb::data_signature::{SignerPolicy, VerifiedSigner, verify_artifact_signature};
use velella_ebb::data_source::{DataSourceOptions, verify_data_bundle};
use velella_ebb::data_update::delta::{
    MAX_DELTA_MEMORY_BYTES, check_delta_target_signature, reconstruct_data_delta,
};
use velella_ebb::registry::validate_registry_v2;

fn repository(path: &str) -> std::path::PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("../..")
        .join(path)
}

fn bytes(path: &str) -> Vec<u8> {
    std::fs::read(repository(path)).unwrap()
}

fn read(path: &str) -> Value {
    serde_json::from_slice(&bytes(path)).unwrap()
}

fn text(value: &Value) -> &str {
    value.as_str().unwrap()
}

fn verify_bundle(input: &Value) -> Value {
    let options = DataSourceOptions {
        ebb_version: Some(text(&input["readerVersion"]).to_owned()),
        verify_signature: Some(Arc::new(|_: &[u8], _: &str| {
            Ok(VerifiedSigner {
                identity: "synthetic integrity fixture".to_owned(),
                issuer: "synthetic integrity fixture".to_owned(),
            })
        })),
        ..DataSourceOptions::default()
    };
    let bundle = input["bundle"].to_string();
    let Err(error) = verify_data_bundle(bundle.as_bytes(), "checked separately", &options) else {
        return json!({ "decision": "accept", "reason": "verified" });
    };
    let message = error.message;
    let has = |part: &str| message.contains(part);
    let reason = if message.starts_with("Unsupported bundle format") {
        "unsupported-format"
    } else if message.starts_with("The bundle needs Ebb") {
        "minimum-version"
    } else if has("listed but missing") || has("present but not listed") || has("is incomplete") {
        "file-set"
    } else if has(" bytes, not ") {
        "file-size"
    } else if has("does not match its digest") {
        "file-digest"
    } else if has("content digest does not match") {
        "content-digest"
    } else {
        "invalid-bundle"
    };
    json!({ "decision": "reject", "reason": reason })
}

fn verify_signature(input: &Value) -> Value {
    let fixture = |name: &str| bytes(&format!("conformance/fixtures/distribution/{name}"));
    let reject = |reason: &str| json!({ "decision": "reject", "reason": reason });
    let Some(signature) = input["signature"].as_str() else {
        return reject("missing-signature");
    };
    let mut policy = serde_json::to_value(SignerPolicy::default()).unwrap();
    for (key, value) in input["policy"].as_object().into_iter().flatten() {
        policy[key] = value.clone();
    }
    let policy: SignerPolicy = serde_json::from_value(policy).unwrap();
    let root: Value = serde_json::from_slice(&fixture(text(&input["trustedRoot"]))).unwrap();
    let result = verify_artifact_signature(
        &fixture(text(&input["artifact"])),
        &String::from_utf8(fixture(signature)).unwrap(),
        Some(&policy),
        Some(&root),
    );
    match result {
        Ok(_) => json!({ "decision": "accept", "reason": "verified" }),
        Err(error) if error.0.contains("does not match policy pattern") => reject("wrong-identity"),
        Err(error) if error.0.contains("does not match policy issuer") => reject("wrong-issuer"),
        Err(_) => reject("invalid-signature"),
    }
}

fn update(input: &Value) -> Value {
    let decision = |decision: &str, reason: &str| json!({ "decision": decision, "reason": reason });
    let cache = input.get("cache").filter(|c| !c.is_null());
    let incoming = &input["incoming"];
    match input["state"].as_str() {
        Some("offline") => {
            let Some(cache) = cache else {
                return decision("reject", "cache-unavailable");
            };
            let time = |value: &Value| {
                chrono::DateTime::parse_from_rfc3339(text(value))
                    .unwrap()
                    .timestamp_millis()
            };
            let age = (time(&input["now"]) - time(&cache["createdAt"])).div_euclid(86_400_000);
            return json!({ "decision": "keep", "reason": "offline-cache", "ageDays": age.max(0) });
        }
        Some("interrupted") => {
            let kept = if cache.is_some() { "keep" } else { "reject" };
            return decision(kept, "download-interrupted");
        }
        _ => {}
    }
    let target = |value: &Value| RollbackCheckTarget {
        version: value["version"].as_str().unwrap_or_default().to_owned(),
        created_at: value["createdAt"].as_str().map(str::to_owned),
        sequence: value["sequence"].as_f64(),
    };
    if cache.is_some_and(|c| check_rollback_guard(&target(c), &target(incoming), false).is_some()) {
        return decision("reject", "rollback");
    }
    if !SUPPORTED_BUNDLE_SCHEMA_VERSIONS.contains(&text(&incoming["schemaVersion"])) {
        return decision("reject", "unsupported-format");
    }
    if cache.is_some_and(|c| c["contentDigest"] == incoming["contentDigest"]) {
        return decision("keep", "same-release");
    }
    decision("accept", "new-release")
}

#[test]
fn distribution() {
    let vectors = read("conformance/vectors/distribution.json");
    let vectors = vectors.as_array().unwrap();
    assert!(vectors.len() > 20);
    for vector in vectors {
        let input = &vector["input"];
        let answer = match text(&vector["operation"]) {
            "verify-bundle" => verify_bundle(input),
            "verify-signature" => verify_signature(input),
            "update" => update(input),
            other => panic!("unknown operation {other}"),
        };
        assert_eq!(answer, vector["expected"], "{}", vector["id"]);
    }
}

#[test]
fn incremental_data_updates() {
    let vectors = read("conformance/vectors/incremental-data-updates.json");
    let vectors = vectors.as_array().unwrap();
    assert_eq!(vectors.len(), 11);
    for vector in vectors {
        let input = &vector["input"];
        let decode = |key: &str| base64(text(&input[key]));
        let (base, signature) = (decode("baseBase64"), decode("signatureBase64"));
        let delta = &input["delta"];
        let result = reconstruct_data_delta(delta, &base, MAX_DELTA_MEMORY_BYTES)
            .and_then(|out| check_delta_target_signature(delta, &signature, None).map(|()| out));
        let expected = &vector["expected"];
        assert_eq!(
            result.is_ok(),
            expected["valid"] == true,
            "{}: {result:?}",
            vector["id"]
        );
        if let Ok(out) = result {
            assert_eq!(sha256_hex(out), text(&expected["targetSha256"]));
        }
    }
}

fn base64(text: &str) -> Vec<u8> {
    let mut out = Vec::new();
    let (mut bits, mut count) = (0u32, 0);
    for byte in text.bytes().take_while(|b| *b != b'=') {
        let alphabet = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
        let value = alphabet.iter().position(|a| *a == byte).unwrap();
        bits = (bits << 6) | value as u32;
        count += 6;
        if count >= 8 {
            count -= 8;
            out.push((bits >> count) as u8);
        }
    }
    out
}

/// The embedded registries are the ones assembled from the shards, so this needs no `npm run build`. Where the
/// assembled file is there too, the two must be equal.
#[test]
fn every_registry_loads_to_the_rules_in_its_file() {
    let loader = create_bundled_loader().unwrap();
    for ecosystem in BUNDLED_ECOSYSTEMS {
        let path = format!("registry/{ecosystem}.json");
        let document = loader.read(&path).unwrap();
        if repository(&path).is_file() {
            assert_eq!(*document, read(&path), "{ecosystem}");
        }
        let registry =
            validate_registry_v2(&document).unwrap_or_else(|e| panic!("{ecosystem}: {e}"));
        let rules = serde_json::to_value(&registry.rules).unwrap();
        assert_eq!(rules, document["rules"], "{ecosystem}");
    }
}

/// A real signed release: the signature, identity, digests and every registry.
#[test]
fn a_published_bundle_verifies() {
    let bundle = bytes("tests/fixtures/published-bundles/ebb-data-2026.12.04.json.gz");
    let signature = String::from_utf8(bytes(
        "tests/fixtures/published-bundles/ebb-data-2026.12.04.json.sigstore.json",
    ))
    .unwrap();
    let options = DataSourceOptions {
        ebb_version: Some("0.2.10".to_owned()),
        ..DataSourceOptions::default()
    };
    let verified = verify_data_bundle(&bundle, &signature, &options).unwrap();
    assert_eq!(verified.bundle["manifest"]["version"], "2026.12.04");

    let mut tampered = velella_ebb::data_bundle::decompress_bundle(&bundle).unwrap();
    tampered.push(' ');
    let error = verify_data_bundle(tampered.as_bytes(), &signature, &options).unwrap_err();
    assert_eq!(
        error.message,
        "The signature did not verify: digest mismatch"
    );
}

/// The cases of `tests/data-signature.test.ts`: one fault each, and both implementations answer in the same words.
#[test]
fn log_entries_are_checked_as_in_typescript() {
    let file = read("tests/fixtures/sigstore/log-cases.json");
    let policy: SignerPolicy = serde_json::from_value(file["policy"].clone()).unwrap();
    let cases = file["cases"].as_array().unwrap();
    assert!(cases.len() > 40);
    for case in cases {
        let answer = verify_artifact_signature(
            text(&file["artifact"]).as_bytes(),
            &case["bundle"].to_string(),
            Some(&policy),
            Some(case.get("trustedRoot").unwrap_or(&file["trustedRoot"])),
        );
        let refused = answer.err().map(|error| error.0);
        assert_eq!(
            refused.as_deref(),
            case["refused"].as_str(),
            "{}",
            case["id"]
        );
    }
}

/// A published signature that carries another release file's genuine log entry.
#[test]
fn a_genuine_entry_of_another_file_is_refused() {
    let log = bytes("conformance/fixtures/distribution/release-log.jsonl");
    let mut bundle = read("conformance/fixtures/distribution/release-log.jsonl.sigstore.json");
    verify_artifact_signature(&log, &bundle.to_string(), None, None).unwrap();
    let data = read("tests/fixtures/published-bundles/ebb-data-2026.12.04.json.sigstore.json");
    bundle["verificationMaterial"]["tlogEntries"] =
        data["verificationMaterial"]["tlogEntries"].clone();
    // That entry was also logged before this certificate was issued, which `sigstore-verify` notices first.
    assert!(verify_artifact_signature(&log, &bundle.to_string(), None, None).is_err());
}
