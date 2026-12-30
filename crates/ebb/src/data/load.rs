//! Ported from `src/data/load.ts`: the loaded ecosystems of the active data.
//!
//! The default loader is the active data (`data_source`), which TypeScript connects with `setNodeLoaderProvider`.

use std::collections::HashMap;
use std::sync::{Arc, LazyLock, Mutex, MutexGuard};

use serde_json::{Value, json};

pub use super::ecosystems::BUNDLED_ECOSYSTEMS;
use super::loader::DataLoader;
use crate::data_source::get_active_data_sync;
use crate::errors::EbbError;
use crate::purl::parse_purl;
use crate::registry::validate_registry_v2;
use crate::types::registry::RegistryRule;
use crate::vers::compile::compile_rules_vers;

/// One validated registry with what TypeScript keeps in its `loaded*` maps.
#[derive(Debug)]
pub struct Ecosystem {
    pub rules: Vec<RegistryRule>,
    pub unmaintained: Vec<Value>,
    pub runtime_support: Vec<Value>,
    pub support_context: Value,
    /// The registry as parsed, with the key order of the file.
    pub document: Arc<Value>,
}

#[derive(Default)]
struct State {
    loader: Option<Arc<dyn DataLoader>>,
    version: u64,
    loaded: HashMap<String, Arc<Ecosystem>>,
    support_context: HashMap<String, Value>,
}

static STATE: LazyLock<Mutex<State>> = LazyLock::new(Mutex::default);

fn state() -> MutexGuard<'static, State> {
    STATE
        .lock()
        .unwrap_or_else(std::sync::PoisonError::into_inner)
}

impl State {
    fn reset(&mut self, loader: Option<Arc<dyn DataLoader>>) {
        self.loader = loader;
        self.version += 1;
        self.loaded.clear();
        self.support_context.clear();
    }
}

/// Sets the active data loader for this process.
pub fn set_data_loader(loader: Arc<dyn DataLoader>) {
    let mut state = state();
    if state
        .loader
        .as_ref()
        .is_some_and(|current| Arc::ptr_eq(current, &loader))
    {
        return;
    }
    state.reset(Some(loader));
}

pub fn get_data_loader() -> Result<Arc<dyn DataLoader>, EbbError> {
    if let Some(loader) = state().loader.clone() {
        return Ok(loader);
    }
    // Resolved outside the lock: resolving reads files.
    let data: Arc<dyn DataLoader> = Arc::new(get_active_data_sync()?);
    Ok(state().loader.get_or_insert(data).clone())
}

/// Incremented on loader changes.
pub fn get_data_loader_version() -> u64 {
    state().version
}

fn generic_ecosystem(name: &str) -> Option<&'static str> {
    Some(match name {
        "android" => "android",
        "cpp" => "cpp",
        "dart" => "dart",
        "database" => "database",
        "deno" => "deno",
        "dotnet" => "dotnet",
        "elixir" => "elixir",
        "go" | "golang" => "go",
        "haskell" => "haskell",
        "helm"
        | "linux"
        | "linux-cip"
        | "minio"
        | "minio-community-binary"
        | "odoo"
        | "odoo-enterprise" => "infrastructure",
        "ios" | "swift" => "swift",
        "java" | "jdk" => "java",
        "kubernetes" | "k8s" => "kubernetes",
        "node" | "nodejs" => "nodejs",
        "php" => "php",
        "python" => "python",
        "ruby" => "ruby",
        "rust" => "rust",
        "scala" => "scala",
        "serverless" => "serverless",
        "shell" => "shell",
        "terraform" => "terraform",
        _ => return None,
    })
}

fn type_ecosystems(kind: &str) -> Option<&'static [&'static str]> {
    Some(match kind {
        "npm" => &["npm", "osv"],
        "pypi" => &["python", "osv"],
        "cargo" => &["rust", "osv"],
        "golang" => &["go", "osv"],
        "composer" => &["php", "osv"],
        "gem" => &["ruby", "osv"],
        "nuget" => &["dotnet", "osv"],
        "maven" => &["java", "scala", "osv"],
        "pub" => &["dart", "osv"],
        "hex" => &["elixir", "osv"],
        "hackage" => &["haskell", "osv"],
        "swift" => &["swift", "osv"],
        "conan" => &["cpp", "osv"],
        "deno" => &["deno", "osv"],
        "github-actions" => &["github-actions", "osv"],
        "docker" | "oci" => &["container", "ci-images", "osv"],
        "terraform" => &["terraform", "osv"],
        "deb" | "apk" | "rpm" => &["distro", "osv"],
        _ => return None,
    })
}

fn owned(names: &[&str]) -> Vec<String> {
    names.iter().map(|name| (*name).to_owned()).collect()
}

/// The ecosystems the routing table names, or `None` for "all of them".
fn routed(purl_or_name: &str) -> Option<Vec<String>> {
    if !purl_or_name.to_lowercase().starts_with("pkg:") {
        // A bare product name could belong to any ecosystem.
        return None;
    }
    let parsed = parse_purl(purl_or_name).ok()?;
    let kind = parsed.kind.to_lowercase();
    if kind == "generic"
        && let Some(ecosystem) = generic_ecosystem(&parsed.name.to_lowercase())
    {
        return Some(owned(&[ecosystem, "osv"]));
    }
    type_ecosystems(&kind).map(owned)
}

/// Which ecosystems likely provide rules for a PURL or bare product name.
pub fn purl_to_ecosystems(purl_or_name: &str) -> Vec<String> {
    routed(purl_or_name).unwrap_or_else(|| owned(&BUNDLED_ECOSYSTEMS))
}

/// Package routing with the loader's exact owners.
pub fn rule_ecosystems(identity: &str, alias: Option<&str>) -> Result<Vec<String>, EbbError> {
    let loader = get_data_loader()?;
    let hinted = routed(identity);
    if !loader.has_registry_owners() {
        return Ok(hinted.unwrap_or_else(|| owned(&BUNDLED_ECOSYSTEMS)));
    }
    let direct = loader.registry_owners(identity).or(hinted);
    let (Some(direct), Some(alias)) = (&direct, alias.filter(|alias| !alias.is_empty())) else {
        return Ok(direct.unwrap_or_else(|| owned(&BUNDLED_ECOSYSTEMS)));
    };
    let indirect = loader
        .registry_owners(alias)
        .unwrap_or_else(|| purl_to_ecosystems(alias));
    Ok(BUNDLED_ECOSYSTEMS
        .iter()
        .filter(|e| direct.iter().chain(&indirect).any(|found| found == *e))
        .map(|e| (*e).to_owned())
        .collect())
}

pub fn is_ecosystem_loaded(ecosystem: &str) -> bool {
    state().loaded.contains_key(ecosystem)
}

/// Clears the loaded data and the loader.
pub fn clear_loaded_ecosystems() {
    state().reset(None);
}

/// Loads, validates and caches one ecosystem.
pub fn load_ecosystem(ecosystem: &str) -> Result<Arc<Ecosystem>, EbbError> {
    let loader = get_data_loader()?;
    if let Some(cached) = state().loaded.get(ecosystem) {
        return Ok(cached.clone());
    }
    let document = loader.read(&format!("registry/{ecosystem}.json"))?;
    let registry = validate_registry_v2(&document)?;
    compile_rules_vers(&registry.rules)?;
    let loaded = Arc::new(Ecosystem {
        rules: registry.rules,
        unmaintained: registry.unmaintained.unwrap_or_default(),
        runtime_support: registry.runtime_support.unwrap_or_default(),
        support_context: registry
            .support_context
            .unwrap_or_else(|| json!({ "claims": [] })),
        document,
    });
    state().loaded.insert(ecosystem.to_owned(), loaded.clone());
    Ok(loaded)
}

/// The support-context claims of an ecosystem, or `None` when its registry cannot be read.
pub fn load_support_context_data(ecosystem: &str) -> Result<Option<Value>, EbbError> {
    let loader = get_data_loader()?;
    if let Some(cached) = state().support_context.get(ecosystem) {
        return Ok(Some(cached.clone()));
    }
    let registry = loader
        .read(&format!("registry/{ecosystem}.json"))
        .and_then(|document| validate_registry_v2(&document));
    let Ok(registry) = registry else {
        return Ok(None);
    };
    let data = registry
        .support_context
        .unwrap_or_else(|| json!({ "claims": [] }));
    state()
        .support_context
        .insert(ecosystem.to_owned(), data.clone());
    Ok(Some(data))
}

/// Loads the named ecosystems, or all of them.
pub fn preload(ecosystems: Option<&[&str]>) -> Result<(), EbbError> {
    for ecosystem in ecosystems.unwrap_or(&BUNDLED_ECOSYSTEMS) {
        load_ecosystem(ecosystem)?;
    }
    Ok(())
}
