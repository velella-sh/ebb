//! `data_update::update` from a local bundle, and the requests it refuses before doing anything.

use std::sync::Arc;

use velella_ebb::data_bundle::{BuildOptions, build_data_bundle, serialize_data_bundle};
use velella_ebb::data_signature::VerifiedSigner;
use velella_ebb::data_source::DataSourceOptions;
use velella_ebb::data_update::types::DataUpdateOptions;
use velella_ebb::data_update::update;
use velella_ebb::errors::EbbErrorCode;

#[test]
fn update_from_a_local_bundle() {
    let directory = std::env::temp_dir().join(format!("ebb-e4-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&directory);
    std::fs::create_dir_all(&directory).unwrap();
    let bundle = build_data_bundle(&BuildOptions {
        root: Some(concat!(env!("CARGO_MANIFEST_DIR"), "/../..").to_owned()),
        created_at: "2099-01-01T00:00:00Z".to_owned(),
        minimum_ebb_version: "0.3.0".to_owned(),
        sequence: Some(1.0),
        ecosystem: Some("osv".to_owned()),
        ..BuildOptions::default()
    })
    .unwrap();
    let file = directory.join("bundle.json").to_string_lossy().into_owned();
    std::fs::write(&file, serialize_data_bundle(&bundle).unwrap()).unwrap();
    std::fs::write(format!("{file}.sigstore.json"), "{}").unwrap();

    let options = DataUpdateOptions {
        source: DataSourceOptions {
            cache_directory: Some(directory.join("cache").to_string_lossy().into_owned()),
            ebb_version: Some("9.0.0".to_owned()),
            verify_signature: Some(Arc::new(|_: &[u8], _: &str| {
                Ok(VerifiedSigner {
                    identity: "test".to_owned(),
                    issuer: "test".to_owned(),
                })
            })),
            ..DataSourceOptions::default()
        },
        from: Some(file.clone()),
        // A local file needs no network.
        offline: true,
        ..DataUpdateOptions::default()
    };

    let both = update(&DataUpdateOptions {
        delta: Some(file.clone()),
        ..options.clone()
    })
    .unwrap_err();
    assert!(both.message.starts_with("Use either --from"), "{both}");
    let offline = update(&DataUpdateOptions {
        from: None,
        ..options.clone()
    })
    .unwrap_err();
    assert_eq!(offline.code, EbbErrorCode::Offline);
    let version = update(&DataUpdateOptions {
        version: Some("latest".to_owned()),
        ..options.clone()
    })
    .unwrap_err();
    assert_eq!(version.code, EbbErrorCode::InvalidDataVersion);

    assert_eq!(update(&options).unwrap().status, "updated");
    assert_eq!(update(&options).unwrap().status, "up-to-date");
    let fresh = update(&DataUpdateOptions {
        if_older_than: Some("36500d".to_owned()),
        ..options
    })
    .unwrap();
    assert_eq!(fresh.skipped, Some(true));
    std::fs::remove_dir_all(&directory).unwrap();
}
