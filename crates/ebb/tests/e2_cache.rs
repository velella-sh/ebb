//! Resolving, pinning, updating and rolling back a cache, with the signature check replaced as TypeScript's tests do.

use std::sync::Arc;

use serde_json::{Value, json};
use velella_ebb::cache_lock::{CacheLockOptions, with_cache_lock};
use velella_ebb::data::loader::DataLoader;
use velella_ebb::data_bundle::{BuildOptions, build_data_bundle, serialize_data_bundle};
use velella_ebb::data_signature::VerifiedSigner;
use velella_ebb::data_source::{DataSourceOptions, resolve_active_data_sync};
use velella_ebb::data_status::data_status_from;
use velella_ebb::data_update::apply::{PendingUpdate, apply_update, rollback, rule_changes};
use velella_ebb::data_update::download::LatestRelease;
use velella_ebb::data_update::types::DataUpdateOptions;
use velella_ebb::data_update::verify::verify_release;
use velella_ebb::errors::EbbErrorCode;

#[test]
fn update_pin_roll_back() {
    let directory = std::env::temp_dir().join(format!("ebb-e2-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&directory);
    let cache = directory.to_string_lossy().into_owned();
    let source = DataSourceOptions {
        cache_directory: Some(cache.clone()),
        ebb_version: Some("9.0.0".to_owned()),
        verify_signature: Some(Arc::new(|_: &[u8], _: &str| {
            Ok(VerifiedSigner {
                identity: "test".to_owned(),
                issuer: "test".to_owned(),
            })
        })),
        ..DataSourceOptions::default()
    };
    let root = concat!(env!("CARGO_MANIFEST_DIR"), "/../..").to_owned();
    let update = |day: &str, sequence: f64| {
        let bundle = build_data_bundle(&BuildOptions {
            root: Some(root.clone()),
            created_at: format!("{day}T00:00:00Z"),
            minimum_ebb_version: "0.3.0".to_owned(),
            sequence: Some(sequence),
            // One small registry keeps the test quick; a scoped bundle takes the same path.
            ecosystem: Some("osv".to_owned()),
            ..BuildOptions::default()
        })
        .unwrap();
        let bytes = serialize_data_bundle(&bundle).unwrap().into_bytes();
        let latest = LatestRelease {
            version: day.replace('-', "."),
            bundle_url: String::new(),
            signature_url: String::new(),
            delta_url: None,
            release_log_url: None,
            release_log_signature_url: None,
        };
        let verified = verify_release(&latest, &bytes, "{}", &source).unwrap();
        let before = resolve_active_data_sync(&source).unwrap();
        let rules = rule_changes(&before, verified.bundle["files"].as_object().unwrap()).unwrap();
        let options = DataUpdateOptions {
            source: source.clone(),
            ..DataUpdateOptions::default()
        };
        apply_update(
            PendingUpdate {
                bytes,
                signature: "{}".to_owned(),
                verified,
                rules,
                cache: cache.clone(),
                release_log: None,
                releases_etag: Some("\"tag\"".to_owned()),
            },
            &options,
        )
    };

    assert_eq!(update("2099-01-01", 2.0).unwrap().status, "updated");
    assert_eq!(update("2099-01-01", 2.0).unwrap().status, "up-to-date");
    let older = update("2098-01-01", 1.0).unwrap_err();
    assert!(
        older
            .message
            .contains("sequence 1 is older than active sequence 2"),
        "{older}"
    );
    let second = update("2099-02-01", 3.0).unwrap();
    assert_eq!(second.from.version, "2099.01.01");
    assert_eq!(second.to.version, "2099.02.01");

    let active = resolve_active_data_sync(&source).unwrap();
    assert_eq!(active.info.source, "cache");
    assert!(active.read("registry/osv.json").unwrap()["rules"].is_array());
    let status = data_status_from(&active, None, Some(&cache), None);
    assert_eq!(status.rollback_version.as_deref(), Some("2099.01.01"));

    assert_eq!(rollback(&source, None).unwrap().to.version, "2099.01.01");
    // Copied from TypeScript: leaving a one-ecosystem bundle for the bundled data removes `active.json`, then fails
    // to count the rules of the registries the old bundle never had.
    let scoped = rollback(&source, None).unwrap_err();
    assert_eq!(
        scoped.message,
        "The data bundle has no registry/ai-models.json."
    );
    let nothing = rollback(&source, None).unwrap_err();
    assert!(
        nothing
            .message
            .starts_with("Cannot roll back: active data is bundled")
    );

    let pin = |version: &str| {
        resolve_active_data_sync(&DataSourceOptions {
            pinned_version: Some(version.to_owned()),
            ..source.clone()
        })
    };
    assert_eq!(pin("2099.02.01").unwrap().info.source, "pinned");
    assert!(pin("2001.01.01").unwrap_err().missing);
    assert!(pin("latest").unwrap_err().malformed);

    std::fs::write(directory.join("data/active.json"), "nonsense").unwrap();
    let fallback = resolve_active_data_sync(&source).unwrap();
    assert_eq!(fallback.info.warnings.len(), 1);

    let quick = CacheLockOptions {
        timeout_ms: Some(10),
        ..CacheLockOptions::default()
    };
    let held: Value = json!(null);
    let busy = with_cache_lock(
        &cache,
        || with_cache_lock(&cache, || Ok(held.clone()), quick),
        quick,
    )
    .unwrap_err();
    assert_eq!(busy.code, EbbErrorCode::DataUpdateFailed);
    assert!(busy.message.contains("update in progress"));
    std::fs::remove_dir_all(directory).unwrap();
}
