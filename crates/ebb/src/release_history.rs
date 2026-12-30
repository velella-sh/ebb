//! Ported from `src/release-history.ts`.

use std::collections::HashMap;
use std::sync::LazyLock;

use serde_json::{Map, Value};

use crate::data::bundled_data::bundled_text;
use crate::purl::js_cmp;
use crate::purl_alias::registered_rule_alias;

fn products() -> &'static HashMap<String, Value> {
    static PRODUCTS: LazyLock<HashMap<String, Value>> = LazyLock::new(|| {
        let text = bundled_text("registry/tables/release-history.json")
            .expect("build.rs embeds the table");
        let table: Value = serde_json::from_str(&text).expect("a bundled table is JSON");
        let mut products = HashMap::new();
        for row in table["products"].as_array().into_iter().flatten() {
            for purl in row["purls"].as_array().into_iter().flatten() {
                if let Some(purl) = purl.as_str() {
                    products.insert(purl.to_owned(), row.clone());
                }
            }
        }
        products
    });
    &PRODUCTS
}

/// `{ history?, versionCommand?, versionCommandSource? }` for a normalized product identity.
pub fn release_history_for(purl: Option<&str>, as_of: Option<&str>) -> Map<String, Value> {
    let mut result = Map::new();
    let row = purl.and_then(|purl| {
        products()
            .get(purl)
            .or_else(|| registered_rule_alias(purl).and_then(|alias| products().get(alias)))
    });
    let Some(row) = row else { return result };
    // The import is a snapshot. Older as-of queries cannot say which version was latest then.
    let visible = |source: &Value| {
        as_of.is_none_or(|as_of| {
            js_cmp(source["accessedAt"].as_str().unwrap_or_default(), as_of).is_le()
        })
    };
    if let Some(history) = row.get("history").filter(|h| visible(&h["source"])) {
        result.insert("history".to_owned(), history.clone());
    }
    if let (Some(command), Some(source)) =
        (row.get("versionCommand"), row.get("versionCommandSource"))
        && visible(source)
    {
        result.insert("versionCommand".to_owned(), command.clone());
        result.insert("versionCommandSource".to_owned(), source.clone());
    }
    result
}
