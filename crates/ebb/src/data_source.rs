//! Ported from `src/data-source.ts`: which data a scan uses. Reads only local files.

use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};
use std::sync::{Arc, LazyLock, Mutex, MutexGuard};

use regex::Regex;
use serde::Serialize;
use serde_json::{Value, json};

use crate::cache_paths::default_cache_directory;
use crate::data::bundled_data::{BUNDLED_REVIEWED_THROUGH, bundled_text};
use crate::data::load::{clear_loaded_ecosystems, purl_to_ecosystems};
use crate::data::loader::DataLoader;
use crate::data::verdict_data::{VerdictRegistry, verdict_registry};
use crate::data_bundle::{
    data_bundle_error, data_bundle_integrity_problems, data_bundle_shape_problems, gunzip, is_gzip,
    normalize_legacy_bundle, required_bundle_paths,
};
use crate::data_signature::{
    DataSignatureError, SignerPolicy, VerifiedSigner, verify_artifact_signature,
};
use crate::errors::{EbbError, EbbErrorCode};
use crate::packed::compact_registry::decode_registry;
use crate::purl::js_cmp;
use crate::registry::{clear_registry_cache, js_string};
use crate::vers::semver::compare_strict_semver;
use crate::version::VERSION;

pub const BUNDLE_FILE: &str = "bundle.json";
pub const SIGNATURE_FILE: &str = "bundle.json.sigstore.json";
pub const ACTIVE_FILE: &str = "active.json";

/// Registries a historical full bundle may lack, with the first Ebb version whose bundles must carry them.
const LATER_REGISTRIES: [(&str, &str, &str); 5] = [
    ("registry/infrastructure.json", "infrastructure", "0.2.2"),
    ("registry/distro.json", "distro", "0.2.4"),
    ("registry/helm-charts.json", "helm-charts", "0.2.4"),
    ("registry/ai-models.json", "ai-models", "0.2.9"),
    ("registry/haskell.json", "haskell", "0.2.11"),
];

fn later_registry(path: &str) -> Option<(&'static str, &'static str)> {
    LATER_REGISTRIES
        .iter()
        .find(|(later, _, _)| *later == path)
        .map(|(_, ecosystem, since)| (*ecosystem, *since))
}

/// Replaces the signature check; only tests use it.
pub type VerifySignature =
    Arc<dyn Fn(&[u8], &str) -> Result<VerifiedSigner, EbbError> + Send + Sync>;

#[derive(Clone, Default)]
pub struct DataSourceOptions {
    pub cache_directory: Option<String>,
    pub ebb_version: Option<String>,
    /// A bundle version in the cache, or `bundled`. A pin that cannot be met is an error.
    pub pinned_version: Option<String>,
    pub signer_policy: Option<SignerPolicy>,
    pub trusted_root: Option<Arc<Value>>,
    pub verify_signature: Option<VerifySignature>,
}

impl DataSourceOptions {
    /// `{ ...configured, ...options }`.
    fn over(&self, base: &Self) -> Self {
        Self {
            cache_directory: self
                .cache_directory
                .clone()
                .or(base.cache_directory.clone()),
            ebb_version: self.ebb_version.clone().or(base.ebb_version.clone()),
            pinned_version: self.pinned_version.clone().or(base.pinned_version.clone()),
            signer_policy: self.signer_policy.clone().or(base.signer_policy.clone()),
            trusted_root: self.trusted_root.clone().or(base.trusted_root.clone()),
            verify_signature: self
                .verify_signature
                .clone()
                .or(base.verify_signature.clone()),
        }
    }
}

/// TypeScript's `DataPinError`; other errors of resolving carry neither flag.
#[derive(Clone, Debug, PartialEq)]
pub struct DataPinError {
    /// The pin is not a data version at all.
    pub malformed: bool,
    /// The pinned version is not in the cache.
    pub missing: bool,
    pub error: EbbError,
}

impl DataPinError {
    fn new(message: String, malformed: bool, missing: bool) -> Self {
        let code = if malformed {
            EbbErrorCode::InvalidDataVersion
        } else {
            EbbErrorCode::DataUnavailable
        };
        Self {
            malformed,
            missing,
            error: EbbError::plain(code, message),
        }
    }
}

impl From<EbbError> for DataPinError {
    fn from(error: EbbError) -> Self {
        Self {
            malformed: false,
            missing: false,
            error,
        }
    }
}

impl From<DataPinError> for EbbError {
    fn from(error: DataPinError) -> Self {
        error.error
    }
}

#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DataSourceInfo {
    /// `bundled`, `cache` or `pinned`.
    pub source: &'static str,
    /// Bundle version for cached data; the Ebb release for bundled data.
    pub version: String,
    /// When the bundle was built; `None` for bundled data.
    pub created_at: Option<String>,
    pub content_digest: Option<String>,
    /// The most recent review date among the rules in use.
    pub reviewed_through: String,
    pub signer: Option<VerifiedSigner>,
    pub warnings: Vec<String>,
}

struct BundleData {
    files: serde_json::Map<String, Value>,
    documents: Mutex<HashMap<String, Arc<Value>>>,
    /// The bundle is scoped to one ecosystem.
    scoped: bool,
    owners: HashMap<String, Vec<String>>,
}

#[derive(Clone)]
pub struct ActiveData {
    pub info: DataSourceInfo,
    /// Sequence of the verified bundle.
    pub sequence: Option<f64>,
    bundle: Option<Arc<BundleData>>,
}

impl std::fmt::Debug for ActiveData {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("ActiveData")
            .field("info", &self.info)
            .field("sequence", &self.sequence)
            .finish_non_exhaustive()
    }
}

fn read_bundled(path: &str) -> Result<Arc<Value>, EbbError> {
    static CACHE: LazyLock<Mutex<HashMap<String, Arc<Value>>>> = LazyLock::new(Mutex::default);
    if let Some(document) = lock(&CACHE).get(path) {
        return Ok(document.clone());
    }
    let text = bundled_text(path).ok_or_else(|| {
        EbbError::new(
            EbbErrorCode::PackageFileNotFound,
            format!("Ebb package file not found: {path}"),
        )
    })?;
    let value = serde_json::from_str(&text)
        .map_err(|error| EbbError::plain(EbbErrorCode::Internal, error.to_string()))?;
    let document = Arc::new(decode_registry(&value)?);
    lock(&CACHE).insert(path.to_owned(), document.clone());
    Ok(document)
}

fn lock<T>(mutex: &Mutex<T>) -> MutexGuard<'_, T> {
    mutex
        .lock()
        .unwrap_or_else(std::sync::PoisonError::into_inner)
}

/// Exact owners of the bundled identities that type routing would miss.
fn bundled_owners(identity: &str) -> Option<Vec<String>> {
    static OWNERS: LazyLock<HashMap<String, Vec<String>>> = LazyLock::new(|| {
        let text = bundled_text("registry-owners").expect("build.rs embeds it");
        serde_json::from_str(&text).expect("build.rs wrote a map of lists")
    });
    let actual = OWNERS.get(identity)?;
    let inferred = purl_to_ecosystems(identity);
    actual
        .iter()
        .any(|ecosystem| !inferred.contains(ecosystem))
        .then(|| actual.clone())
}

impl DataLoader for ActiveData {
    fn read(&self, path: &str) -> Result<Arc<Value>, EbbError> {
        let Some(bundle) = &self.bundle else {
            return read_bundled(path);
        };
        if let Some(document) = lock(&bundle.documents).get(path) {
            return Ok(document.clone());
        }
        let content = bundle.files.get(path).cloned();
        // A historical full bundle predates later registries. Keep the pin exact with an empty registry.
        let content = match (content, later_registry(path)) {
            (Some(content), _) => content,
            (None, Some((ecosystem, _))) if !bundle.scoped => {
                json!({ "schemaVersion": "ebb.registry.v2", "ecosystem": ecosystem, "rules": [] })
            }
            _ => {
                return Err(data_bundle_error(format!("The data bundle has no {path}.")));
            }
        };
        let document = Arc::new(content);
        lock(&bundle.documents).insert(path.to_owned(), document.clone());
        Ok(document)
    }

    fn verdict_rules(&self, ecosystem: &str) -> Option<Result<VerdictRegistry, EbbError>> {
        match self.bundle {
            None => verdict_registry(ecosystem),
            Some(_) => None,
        }
    }

    fn registry_owners(&self, identity: &str) -> Option<Vec<String>> {
        match &self.bundle {
            None => bundled_owners(identity),
            Some(bundle) => bundle.owners.get(identity).cloned(),
        }
    }

    fn has_registry_owners(&self) -> bool {
        true
    }

    fn snapshot(&self) -> Option<(String, String, Option<String>)> {
        let info = &self.info;
        Some((
            info.source.to_owned(),
            info.version.clone(),
            info.content_digest.clone(),
        ))
    }
}

pub fn cached_bundle_directory(cache: &str, version: &str) -> PathBuf {
    Path::new(cache).join("data").join(version)
}

/// The latest `provenance.reviewedAt` among the rules of the given registries.
pub fn reviewed_through<'a>(registries: impl IntoIterator<Item = &'a Value>) -> String {
    let mut latest = "";
    for registry in registries {
        for rule in registry["rules"].as_array().into_iter().flatten() {
            if let Some(reviewed) = rule["provenance"]["reviewedAt"].as_str()
                && js_cmp(reviewed, latest).is_gt()
            {
                latest = reviewed;
            }
        }
    }
    latest.to_owned()
}

#[derive(Clone, Debug)]
pub struct VerifiedDataBundle {
    /// The bundle in the current contract.
    pub bundle: Value,
    pub signer: VerifiedSigner,
    pub legacy: bool,
}

/// Verify a detached data artifact with the configured signer policy.
pub fn verify_data_artifact(
    bytes: &[u8],
    signature_json: &str,
    options: &DataSourceOptions,
    uncompressed: Option<&[u8]>,
) -> Result<VerifiedSigner, VerifyError> {
    let verify = options
        .verify_signature
        .clone()
        .or_else(|| configured().verify_signature.clone());
    if let Some(verify) = verify {
        return verify(bytes, signature_json).map_err(VerifyError::Other);
    }
    let check = |artifact: &[u8]| {
        verify_artifact_signature(
            artifact,
            signature_json,
            options.signer_policy.as_ref(),
            options.trusted_root.as_deref(),
        )
    };
    match (check(bytes), uncompressed) {
        (Err(error), Some(uncompressed)) if error.0.contains("digest mismatch") => {
            check(uncompressed).map_err(VerifyError::Signature)
        }
        (result, _) => result.map_err(VerifyError::Signature),
    }
}

/// A signature failure, or whatever a custom verifier failed with.
#[derive(Debug)]
pub enum VerifyError {
    Signature(DataSignatureError),
    Other(EbbError),
}

/// Refuses a bundle unless the signature, format, compatibility, completeness and every digest hold.
pub fn verify_data_bundle(
    bytes: &[u8],
    signature_json: &str,
    options: &DataSourceOptions,
) -> Result<VerifiedDataBundle, EbbError> {
    let unzipped;
    let gzipped = is_gzip(bytes);
    let raw: &[u8] = if gzipped {
        unzipped =
            gunzip(bytes).map_err(|_| data_bundle_error("The bundle is gzipped but corrupted."))?;
        &unzipped
    } else {
        bytes
    };
    let signer = verify_data_artifact(bytes, signature_json, options, gzipped.then_some(raw))
        .map_err(|error| match error {
            VerifyError::Signature(error) => data_bundle_error(error.0),
            VerifyError::Other(error) => error,
        })?;
    let parsed: Value = serde_json::from_str(&String::from_utf8_lossy(raw))
        .map_err(|_| data_bundle_error("The bundle is not valid JSON."))?;
    if let Some(problem) = data_bundle_shape_problems(&parsed).into_iter().next() {
        return Err(data_bundle_error(problem));
    }

    let manifest = &parsed["manifest"];
    let minimum = js_string(manifest.get("minimumEbbVersion"));
    let version = options.ebb_version.as_deref().unwrap_or(VERSION);
    if compare_strict_semver(version, &minimum)? < 0 {
        return Err(data_bundle_error(format!(
            "The bundle needs Ebb {minimum} or newer."
        )));
    }
    let listed: HashSet<&str> = manifest["files"]
        .as_array()
        .into_iter()
        .flatten()
        .filter_map(|file| file["path"].as_str())
        .collect();
    let ecosystem = manifest["ecosystem"].as_str().filter(|e| !e.is_empty());
    let required = match ecosystem {
        Some(ecosystem) => vec![format!("registry/{ecosystem}.json")],
        None => required_bundle_paths(),
    };
    let mut missing = Vec::new();
    for path in &required {
        let may_be_absent = match later_registry(path) {
            Some((_, since)) if ecosystem.is_none() => compare_strict_semver(&minimum, since)? < 0,
            _ => false,
        };
        if !listed.contains(path.as_str()) && !may_be_absent {
            missing.push(path.as_str());
        }
    }
    if !missing.is_empty() {
        return Err(data_bundle_error(format!(
            "The bundle is incomplete: {} missing.",
            missing.join(", ")
        )));
    }
    if let Some(problem) = data_bundle_integrity_problems(&parsed).into_iter().next() {
        return Err(data_bundle_error(problem));
    }
    let (bundle, legacy, _) = normalize_legacy_bundle(&parsed);
    Ok(VerifiedDataBundle {
        bundle,
        signer,
        legacy,
    })
}

fn bundled_data(warnings: Vec<String>, ebb_version: &str) -> ActiveData {
    ActiveData {
        info: DataSourceInfo {
            source: "bundled",
            version: ebb_version.to_owned(),
            created_at: None,
            content_digest: None,
            reviewed_through: BUNDLED_REVIEWED_THROUGH.to_owned(),
            signer: None,
            warnings,
        },
        sequence: None,
        bundle: None,
    }
}

/// Active data served from a verified bundle's files.
fn data_from_bundle(
    source: &'static str,
    verified: VerifiedDataBundle,
    warnings: Vec<String>,
) -> ActiveData {
    let manifest = verified.bundle["manifest"].clone();
    let mut bundle = verified.bundle;
    let files = match bundle["files"].take() {
        Value::Object(files) => files,
        _ => serde_json::Map::new(),
    };
    // Bundles can contain packages outside the usual PURL routes.
    let mut owners: HashMap<String, Vec<String>> = HashMap::new();
    for file in files.values() {
        let Some(ecosystem) = file["ecosystem"].as_str() else {
            continue;
        };
        for rule in file["rules"].as_array().into_iter().flatten() {
            if let Some(purl) = rule["purl"].as_str() {
                let list = owners.entry(purl.to_owned()).or_default();
                if !list.iter().any(|found| found == ecosystem) {
                    list.push(ecosystem.to_owned());
                }
            }
        }
    }
    let text = |key: &str| manifest[key].as_str().map(str::to_owned);
    ActiveData {
        info: DataSourceInfo {
            source,
            version: text("version").unwrap_or_default(),
            created_at: text("createdAt"),
            content_digest: text("contentDigest"),
            reviewed_through: reviewed_through(files.values()),
            signer: Some(verified.signer),
            warnings,
        },
        sequence: manifest["sequence"].as_f64(),
        bundle: Some(Arc::new(BundleData {
            files,
            documents: Mutex::default(),
            scoped: manifest["ecosystem"]
                .as_str()
                .is_some_and(|e| !e.is_empty()),
            owners,
        })),
    }
}

fn read_bundle_files(directory: &Path) -> std::io::Result<(Vec<u8>, String)> {
    let bytes = std::fs::read(directory.join(BUNDLE_FILE))?;
    let signature = std::fs::read(directory.join(SIGNATURE_FILE))?;
    Ok((bytes, String::from_utf8_lossy(&signature).into_owned()))
}

fn is_data_version(version: &str) -> bool {
    static VERSION_SHAPE: LazyLock<Regex> = LazyLock::new(|| {
        Regex::new(r"^[0-9]{4}\.[0-9]{2}\.[0-9]{2}(?:\.[0-9]+)?$").expect("a constant pattern")
    });
    VERSION_SHAPE.is_match(version)
}

/// Loads exactly the pinned data, or fails saying how to get it.
fn pinned_data(
    pin: &str,
    cache: &str,
    ebb_version: &str,
    options: &DataSourceOptions,
) -> Result<ActiveData, DataPinError> {
    if pin == "bundled" {
        return Ok(bundled_data(Vec::new(), ebb_version));
    }
    if !is_data_version(pin) {
        return Err(DataPinError::new(
            format!(
                "\"{pin}\" is not a data version. Use a version such as 2026.10.01, or \"bundled\"."
            ),
            true,
            false,
        ));
    }
    let (bytes, signature) =
        read_bundle_files(&cached_bundle_directory(cache, pin)).map_err(|error| {
            if error.kind() == std::io::ErrorKind::NotFound {
                DataPinError::new(
                    format!("Lifecycle data {pin} is pinned but is not in {cache}."),
                    false,
                    true,
                )
            } else {
                EbbError::from(error).into()
            }
        })?;
    let verified = verify_data_bundle(&bytes, &signature, options).map_err(|error| {
        if error.code == EbbErrorCode::DataUnavailable {
            DataPinError::new(
                format!(
                    "Lifecycle data {pin} is pinned but cannot be used: {}",
                    error.message
                ),
                false,
                false,
            )
        } else {
            error.into()
        }
    })?;
    let stored = js_string(verified.bundle["manifest"].get("version"));
    if stored != pin {
        return Err(DataPinError::new(
            format!(
                "Lifecycle data {pin} is pinned but the stored bundle says it is version {stored}."
            ),
            false,
            false,
        ));
    }
    Ok(data_from_bundle("pinned", verified, Vec::new()))
}

/// The version the cache marks active.
fn read_active_version(cache: &str, warnings: &mut Vec<String>) -> Option<String> {
    let unreadable = format!("Ignoring downloaded lifecycle data: {ACTIVE_FILE} is unreadable.");
    let text = match std::fs::read(Path::new(cache).join("data").join(ACTIVE_FILE)) {
        Ok(text) => text,
        Err(error) => {
            if error.kind() != std::io::ErrorKind::NotFound {
                warnings.push(unreadable);
            }
            return None;
        }
    };
    let Ok(active) = serde_json::from_str::<Value>(&String::from_utf8_lossy(&text)) else {
        warnings.push(unreadable);
        return None;
    };
    let version = active["version"].as_str().filter(|v| is_data_version(v));
    if version.is_none() {
        warnings.push(format!(
            "Ignoring downloaded lifecycle data: {ACTIVE_FILE} does not name a valid version."
        ));
    }
    version.map(str::to_owned)
}

/// The downloaded bundle when it verifies and is newer than the bundled data; else the bundled data, saying why.
fn cached_data(
    active: &str,
    cache: &str,
    ebb_version: &str,
    options: &DataSourceOptions,
    mut warnings: Vec<String>,
) -> ActiveData {
    let reason = match read_bundle_files(&cached_bundle_directory(cache, active)) {
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => {
            "its files are missing".to_owned()
        }
        Err(error) => format!("it could not be read ({error})"),
        Ok((bytes, signature)) => match verify_data_bundle(&bytes, &signature, options) {
            Err(error) if error.code == EbbErrorCode::DataUnavailable => error.message,
            Err(error) => format!("it could not be read ({})", error.message),
            Ok(verified) => {
                let created = js_string(verified.bundle["manifest"].get("createdAt"));
                let day = created.get(..10).unwrap_or(&created);
                if day <= BUNDLED_REVIEWED_THROUGH {
                    let version = js_string(verified.bundle["manifest"].get("version"));
                    return bundled_data(
                        vec![format!(
                            "Downloaded lifecycle data {version} is not newer than the data bundled with Ebb {ebb_version}; using the bundled data."
                        )],
                        ebb_version,
                    );
                }
                return data_from_bundle("cache", verified, warnings);
            }
        },
    };
    warnings.push(format!(
        "Ignoring downloaded lifecycle data {active}: {reason} Using the data bundled with Ebb {ebb_version}."
    ));
    bundled_data(warnings, ebb_version)
}

struct Process {
    configured: DataSourceOptions,
    active: Option<ActiveData>,
}

static PROCESS: LazyLock<Mutex<Process>> = LazyLock::new(|| {
    Mutex::new(Process {
        configured: DataSourceOptions::default(),
        active: None,
    })
});

fn configured() -> DataSourceOptions {
    lock(&PROCESS).configured.clone()
}

/// Chooses the data a scan uses. Downloaded data is used only when it verifies completely and is newer than the
/// bundled data.
pub fn resolve_active_data_sync(options: &DataSourceOptions) -> Result<ActiveData, DataPinError> {
    let options = options.over(&configured());
    let ebb_version = options.ebb_version.as_deref().unwrap_or(VERSION);
    let cache = options
        .cache_directory
        .clone()
        .unwrap_or_else(default_cache_directory);
    let mut warnings = Vec::new();
    if let Some(pin) = &options.pinned_version {
        return pinned_data(pin, &cache, ebb_version, &options);
    }
    Ok(match read_active_version(&cache, &mut warnings) {
        None => bundled_data(warnings, ebb_version),
        Some(active) => cached_data(&active, &cache, ebb_version, &options, warnings),
    })
}

/// The data for this process, resolved once with the options of [`configure_active_data`].
pub fn get_active_data_sync() -> Result<ActiveData, DataPinError> {
    if let Some(active) = lock(&PROCESS).active.clone() {
        return Ok(active);
    }
    let resolved = resolve_active_data_sync(&DataSourceOptions::default())?;
    Ok(lock(&PROCESS).active.get_or_insert(resolved).clone())
}

/// Sets how this process resolves data and forgets what was resolved.
pub fn configure_active_data(options: DataSourceOptions) {
    {
        let mut process = lock(&PROCESS);
        process.configured = options;
        process.active = None;
    }
    clear_registry_cache();
    clear_loaded_ecosystems();
}

/// Reads one data file such as `registry/npm.json` from the active data.
pub fn load_data_file(path: &str) -> Result<Arc<Value>, EbbError> {
    get_active_data_sync()?.read(path)
}
