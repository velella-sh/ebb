//! Ported from `src/site-routes.ts`.

use std::collections::{BTreeSet, HashSet};
use std::path::Path;
use std::sync::LazyLock;

use indexmap::IndexMap;
use serde::{Deserialize, Serialize};
use serde_json::Value;

use crate::data::bundled_data::bundled_text;
use crate::data::ecosystems::BUNDLED_ECOSYSTEMS;
use crate::data_bundle::sha256_hex;
use crate::errors::{EbbError, EbbErrorCode};
use crate::purl::js_cmp;

pub fn route_ids_digest(ids: &[String]) -> String {
    sha256_hex(ids.join("\n"))
}

pub fn derive_rule_slug(rule_id: &str) -> String {
    rule_id
        .to_lowercase()
        .split(|c: char| !(c.is_ascii_lowercase() || c.is_ascii_digit()))
        .filter(|part| !part.is_empty())
        .collect::<Vec<_>>()
        .join("-")
}

#[derive(Clone, Debug, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PackedRoutes {
    pub baseline: String,
    pub excluded: Vec<String>,
    pub additional: Vec<String>,
    pub overrides: IndexMap<String, String>,
}

/// The sorted rule ids of the registries in `directory`.
pub fn bundled_route_ids(directory: &Path) -> Result<Vec<String>, EbbError> {
    let mut ids = BTreeSet::new();
    for ecosystem in BUNDLED_ECOSYSTEMS {
        let text = std::fs::read(directory.join(format!("{ecosystem}.json")))?;
        let data: Value = serde_json::from_slice(&text)
            .map_err(|error| EbbError::plain(EbbErrorCode::Internal, error.to_string()))?;
        for rule in data["rules"].as_array().into_iter().flatten() {
            ids.extend(rule["id"].as_str().map(str::to_owned));
        }
    }
    let mut ids: Vec<String> = ids.into_iter().collect();
    ids.sort_by(|a, b| js_cmp(a, b));
    Ok(ids)
}

pub fn unpack_rule_routes(
    packed: &PackedRoutes,
    baseline: &[String],
) -> Result<IndexMap<String, String>, EbbError> {
    if route_ids_digest(baseline) != packed.baseline {
        return Err(EbbError::new(
            EbbErrorCode::Internal,
            "Ebb's bundled rule route catalogue does not match its dictionary.",
        ));
    }
    let excluded: HashSet<&String> = packed.excluded.iter().collect();
    Ok(baseline
        .iter()
        .filter(|id| !excluded.contains(id))
        .chain(&packed.additional)
        .map(|id| {
            let slug = packed
                .overrides
                .get(id)
                .cloned()
                .unwrap_or_else(|| derive_rule_slug(id));
            (id.clone(), slug)
        })
        .collect())
}

/// The signed catalogue of `tools/site-data/public-rule-routes.ts`: an id prefix, then `suffix[:slug]` entries.
fn signed_catalogue(source: &str) -> IndexMap<String, String> {
    let mut routes = IndexMap::new();
    // A Windows checkout ends lines with CRLF; TypeScript's template literal reads them as LF.
    for line in source.lines() {
        let mut entries = line.split(' ');
        let prefix = entries.next().unwrap_or_default();
        for entry in entries {
            let mut parts = entry.split(':');
            let suffix = parts.next().unwrap_or_default();
            let id = if prefix.is_empty() {
                suffix.to_owned()
            } else {
                format!("{prefix}.{suffix}")
            };
            let slug = parts
                .next()
                .map_or_else(|| derive_rule_slug(&id), str::to_owned);
            routes.insert(id, slug);
        }
    }
    routes
}

/// A public evidence page for ids present in the signed site snapshot.
///
/// TypeScript packs the same catalogue against the bundled registry and unpacks it again; the result is equal.
pub fn canonical_rule_url(rule_id: &str) -> Option<String> {
    static ROUTES: LazyLock<IndexMap<String, String>> = LazyLock::new(|| {
        signed_catalogue(&bundled_text("public-rule-routes").expect("build.rs embeds it"))
    });
    ROUTES
        .get(rule_id)
        .map(|slug| format!("https://velella.sh/ebb/rules/{slug}/"))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_the_catalogue() {
        let routes = signed_catalogue("a.b c d:e\r\nf g");
        assert_eq!(routes["a.b.c"], "a-b-c");
        assert_eq!(routes["a.b.d"], "e");
        assert_eq!(derive_rule_slug("--A..b--"), "a-b");
    }
}
