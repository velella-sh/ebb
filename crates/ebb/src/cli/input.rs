//! Ported from `src/cli/input.ts`.

use serde_json::Value;

use crate::purl::{format_purl, js_trim, parse_purl};
use crate::registry::js_string;
use crate::sbom::model::truthy;
use crate::types::result::CheckAllItem;
use crate::validate::js;

fn is_purl(text: &str) -> bool {
    text.to_lowercase().starts_with("pkg:")
}

/// The component without its version, and the version given apart or written in it.
pub fn extract_purl_and_version(
    purl_input: &str,
    explicit_version: Option<&str>,
) -> (String, Option<String>) {
    let trimmed = js_trim(purl_input);
    if let Some(version) = explicit_version.map(js_trim).filter(|v| !v.is_empty()) {
        let version = Some(version.to_owned());
        if !is_purl(trimmed) {
            return (trimmed.to_owned(), version);
        }
        let rewritten = parse_purl(trimmed).and_then(|mut parsed| {
            parsed.version = None;
            format_purl(&parsed)
        });
        return match rewritten {
            Ok(purl) => (purl, version),
            Err(_) => {
                let clean = trimmed
                    .rsplit_once('@')
                    .map_or(trimmed, |(before, _)| before);
                (clean.to_owned(), version)
            }
        };
    }
    if is_purl(trimmed) {
        let split = parse_purl(trimmed).and_then(|mut parsed| {
            let Some(version) = parsed.version.take().filter(|v| !v.is_empty()) else {
                return Ok(None);
            };
            Ok(Some((format_purl(&parsed)?, version)))
        });
        match split {
            Ok(Some((purl, version))) => return (purl, Some(version)),
            Ok(None) => {}
            Err(_) => {
                if let Some((before, after)) = trimmed.rsplit_once('@') {
                    let after = Some(after.to_owned()).filter(|v| !v.is_empty());
                    return (before.to_owned(), after);
                }
            }
        }
    }
    (trimmed.to_owned(), None)
}

fn item(purl: &str, version: Option<&str>) -> CheckAllItem {
    let (purl, version) = extract_purl_and_version(purl, version);
    CheckAllItem {
        purl,
        version: version.unwrap_or_default(),
    }
}

/// The first of `keys` that holds a string.
fn string<'a>(object: &'a Value, keys: &[&str]) -> Option<&'a str> {
    keys.iter().find_map(|key| object[*key].as_str())
}

/// The first of `keys` that holds a list.
fn list<'a>(object: &'a Value, keys: &[&str]) -> &'a [Value] {
    let found = keys.iter().find_map(|key| object[*key].as_array());
    found.map_or(&[], Vec::as_slice)
}

/// `String(object[a] || object[b] || "")`
fn first_truthy(object: &Value, keys: &[&str]) -> String {
    let found = keys
        .iter()
        .filter_map(|key| object.get(*key))
        .find(|v| truthy(v));
    found.map_or_else(String::new, |v| js_string(Some(v)))
}

/// The items of a JSON document, or `None` when it is read line by line instead.
fn document_items(parsed: &Value) -> Option<Vec<CheckAllItem>> {
    let component = |entry: &Value| {
        item(
            string(entry, &["purl"]).unwrap_or_default(),
            string(entry, &["version"]),
        )
    };
    if let Some(entries) = parsed.as_array() {
        return Some(
            entries
                .iter()
                .map(|entry| match entry {
                    Value::String(text) => item(text, None),
                    Value::Object(_) | Value::Array(_) => component(entry),
                    other => CheckAllItem {
                        purl: js_string(Some(other)),
                        version: String::new(),
                    },
                })
                .collect(),
        );
    }
    for key in ["components", "artifacts"] {
        if let Some(entries) = parsed[key].as_array() {
            let with_purl = entries.iter().filter(|entry| entry["purl"].is_string());
            return Some(with_purl.map(component).collect());
        }
    }
    if let Some(packages) = parsed["packages"].as_array() {
        let items: Vec<CheckAllItem> = packages
            .iter()
            .filter_map(|package| {
                let mut purl = string(package, &["purl"]);
                for reference in list(package, &["externalRefs", "externalRef"]) {
                    let kind = first_truthy(reference, &["referenceType", "externalRefType"]);
                    let locator =
                        string(reference, &["referenceLocator", "locator"]).unwrap_or_default();
                    if kind.to_lowercase() == "purl" || locator.starts_with("pkg:") {
                        purl = Some(locator);
                        break;
                    }
                }
                let purl = purl.filter(|p| !p.is_empty())?;
                Some(item(purl, string(package, &["versionInfo", "version"])))
            })
            .collect();
        if !items.is_empty() {
            return Some(items);
        }
    }
    if let Some(elements) = parsed["@graph"].as_array() {
        let items: Vec<CheckAllItem> = elements
            .iter()
            .filter(|element| first_truthy(element, &["@type", "type"]).contains("Package"))
            .filter_map(|element| {
                let purl = list(element, &["externalRef", "externalRefs"])
                    .iter()
                    .filter_map(|reference| string(reference, &["locator", "referenceLocator"]))
                    .find(|locator| locator.starts_with("pkg:"))?;
                Some(item(purl, string(element, &["packageVersion", "version"])))
            })
            .collect();
        if !items.is_empty() {
            return Some(items);
        }
    }
    None
}

/// A JSON list or SBOM, or one component on each line.
pub fn parse_check_all_input(content: &str) -> Vec<CheckAllItem> {
    let trimmed = js_trim(content);
    if (trimmed.starts_with('{') || trimmed.starts_with('['))
        && let Ok(parsed) = js::parse(trimmed)
        && let Some(items) = document_items(&parsed)
    {
        return items;
    }
    trimmed
        .split('\n')
        .map(js_trim)
        .filter(|line| !line.is_empty() && !line.starts_with('#'))
        .map(|line| item(line, None))
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn splits_versions_and_reads_documents() {
        let (purl, version) = extract_purl_and_version("pkg:npm/request@2.88.2", None);
        assert_eq!(
            (purl.as_str(), version.as_deref()),
            ("pkg:npm/request", Some("2.88.2"))
        );
        let items =
            parse_check_all_input(r#"{"components":[{"purl":"pkg:npm/a","version":"1"},{}]}"#);
        assert_eq!(items.len(), 1);
        assert_eq!(
            parse_check_all_input("# c\n\npkg:npm/a@1\n{")[0].version,
            "1"
        );
    }
}
