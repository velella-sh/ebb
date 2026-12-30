//! Ported from `src/data/loader.ts`. Reading is synchronous, so `read` is also TypeScript's `readSync`.

use std::sync::Arc;

use serde_json::Value;

use super::verdict_data::VerdictRegistry;
use crate::errors::{EbbError, EbbErrorCode};

/// Reads ecosystem data by relative path or ecosystem name, such as `registry/npm.json` or `npm`.
pub trait DataLoader: Send + Sync {
    fn read(&self, path: &str) -> Result<Arc<Value>, EbbError>;

    /// The verdict index of a registry, when this loader reads the bundled data. Other loaders answer `None` and
    /// are read and validated in full.
    fn verdict_rules(&self, _ecosystem: &str) -> Option<Result<VerdictRegistry, EbbError>> {
        None
    }

    /// Exact owners for identities that need more than the default PURL routing.
    fn registry_owners(&self, _identity: &str) -> Option<Vec<String>> {
        None
    }

    /// Whether `registry_owners` is implemented.
    fn has_registry_owners(&self) -> bool {
        false
    }

    /// `(source, version, content digest)` of the data, for loaders that know it.
    fn snapshot(&self) -> Option<(String, String, Option<String>)> {
        None
    }
}

fn ecosystem_of(path: &str) -> &str {
    let path = path.strip_prefix("registry/").unwrap_or(path);
    path.strip_suffix(".json").unwrap_or(path)
}

struct JsonLoader(serde_json::Map<String, Value>);

impl DataLoader for JsonLoader {
    fn read(&self, path: &str) -> Result<Arc<Value>, EbbError> {
        let key = ecosystem_of(path);
        let found = [
            key.to_owned(),
            path.to_owned(),
            format!("registry/{key}.json"),
        ]
        .iter()
        .find_map(|name| self.0.get(name).filter(|value| !value.is_null()));
        found.cloned().map(Arc::new).ok_or_else(|| {
            EbbError::new(
                EbbErrorCode::DataUnavailable,
                format!("Ecosystem data for \"{key}\" is not registered in JSON loader."),
            )
        })
    }
}

/// A loader over an in-memory map of JSON data.
pub fn create_json_loader(data_map: serde_json::Map<String, Value>) -> Arc<dyn DataLoader> {
    Arc::new(JsonLoader(data_map))
}

/// Status and body of one GET.
pub type Fetch = Arc<dyn Fn(&str) -> Result<(u16, Vec<u8>), EbbError> + Send + Sync>;

struct FetchLoader {
    base_url: String,
    fetch: Fetch,
}

impl DataLoader for FetchLoader {
    fn read(&self, path: &str) -> Result<Arc<Value>, EbbError> {
        let ecosystem = ecosystem_of(path);
        let (mut status, mut body) =
            (self.fetch)(&format!("{}/ecosystems/{ecosystem}.json", self.base_url))?;
        if !(200..300).contains(&status) {
            (status, body) = (self.fetch)(&format!("{}/{ecosystem}.json", self.base_url))?;
            if !(200..300).contains(&status) {
                return Err(EbbError::new(
                    EbbErrorCode::DataUnavailable,
                    format!("Failed to fetch static API ecosystem for {ecosystem}: HTTP {status}"),
                ));
            }
        }
        serde_json::from_slice(&body)
            .map(Arc::new)
            .map_err(|error| EbbError::plain(EbbErrorCode::Internal, error.to_string()))
    }
}

/// A loader over the static JSON API. The caller supplies the request: the library itself stays offline.
pub fn create_fetch_loader(base_url: Option<&str>, fetch: Fetch) -> Arc<dyn DataLoader> {
    let base_url = base_url.unwrap_or("https://velella.sh/ebb/api/v1");
    Arc::new(FetchLoader {
        base_url: base_url.trim_end_matches('/').to_owned(),
        fetch,
    })
}
