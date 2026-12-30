//! The conformance vectors of package E1, unmodified.
//!
//! `aliases`, `vers-edges` and `cpe` also expect a verdict (status, event, deadline), and `range` expects the
//! overlap of a declared range. Those come from the check engine of package E3, so only the identifiers, versions
//! and matched rule ids are asserted here.

use serde_json::Value;
use std::path::Path;
use velella_ebb::purl::{normalize_purl, parse_purl, purl_identity};
use velella_ebb::vers::vers_contains_str;
use velella_ebb::vers::{parse_vers_lenient, pep440::pep440_matches, validate_vers_versions};
use velella_ebb::{cpe, image_variants, purl_alias};

fn read(path: &str) -> Value {
    let full = Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("../../conformance")
        .join(path);
    serde_json::from_slice(&std::fs::read(full).unwrap()).unwrap()
}

fn list(value: &Value) -> &Vec<Value> {
    let list = value.as_array().unwrap();
    assert!(!list.is_empty());
    list
}

fn text(value: &Value) -> &str {
    value.as_str().unwrap()
}

/// Ids of the rules whose identity and range cover the component.
fn matched(vector: &Value, purl: &str, version: Option<&str>) -> Vec<String> {
    let rules = &vector["rules"];
    // The alias pairs a vector declares, beside the built-in ones.
    let declared = vector["aliases"].as_array().cloned().unwrap_or_default();
    let same = |a: &str, b: &str| {
        purl_alias::same_rule_identity(a, b)
            || declared.iter().any(|pair| {
                [
                    (&pair["purl"], &pair["canonical"]),
                    (&pair["canonical"], &pair["purl"]),
                ]
                .iter()
                .any(|(left, right)| *left == a && *right == b)
            })
    };
    let identity = purl_identity(&normalize_purl(purl).unwrap()).unwrap();
    let embedded = parse_purl(&normalize_purl(purl).unwrap()).unwrap().version;
    let version = version.map(str::to_owned).or(embedded).unwrap();
    let rules = rules.as_array().unwrap();
    // Rules of the queried identity win; aliases answer only when it has none.
    let direct = rules.iter().any(|rule| text(&rule["purl"]) == identity);
    let mut ids: Vec<String> = rules
        .iter()
        .filter(|rule| {
            let purl = text(&rule["purl"]);
            purl == identity || (!direct && same(&identity, purl))
        })
        .filter(|rule| vers_contains_str(text(&rule["vers"]), &version).unwrap_or(false))
        .map(|rule| text(&rule["id"]).to_owned())
        .collect();
    ids.sort();
    ids
}

fn expected_ids(vector: &Value) -> Vec<String> {
    let mut ids: Vec<String> = vector["expected"]["matchedRuleIds"]
        .as_array()
        .unwrap()
        .iter()
        .map(|id| text(id).to_owned())
        .collect();
    ids.sort();
    ids
}

#[test]
fn alias_and_range_edge_vectors_match_the_expected_rules() {
    for file in ["vectors/aliases.json", "vectors/vers-edges.json"] {
        let mut checked = 0;
        for vector in list(&read(file)) {
            let query = &vector["query"];
            let Some(purl) = query["purl"].as_str().filter(|p| p.starts_with("pkg:")) else {
                continue;
            };
            // An invalid version has no matches to compare; the check engine reports why.
            if vector["expected"]["reason"].is_string() {
                continue;
            }
            checked += 1;
            assert_eq!(
                matched(vector, purl, query["version"].as_str()),
                expected_ids(vector),
                "{}",
                vector["id"]
            );
        }
        assert!(checked > 15, "{file}: {checked}");
    }
}

#[test]
fn cpe_vectors_resolve_to_the_expected_component() {
    for vector in list(&read("cpe/vectors.json")) {
        let resolved = cpe::resolve_cpe(text(&vector["cpe"]));
        let expected = &vector["expected"];
        assert_eq!(
            resolved.purl.as_deref(),
            expected["purl"].as_str(),
            "{}",
            vector["id"]
        );
        if let Some(version) = expected["version"].as_str() {
            assert_eq!(
                resolved.version.as_deref(),
                Some(version),
                "{}",
                vector["id"]
            );
        }
        if vector["rules"].is_array()
            && let (Some(purl), Some(version)) = (&resolved.purl, &resolved.version)
        {
            assert_eq!(
                matched(vector, purl, Some(version)),
                expected_ids(vector),
                "{}",
                vector["id"]
            );
        }
    }
}

#[test]
fn range_vectors_parse_with_valid_versions() {
    for vector in list(&read("vectors/range.json")) {
        let rules = vector["rules"].as_array().unwrap();
        for range in std::iter::once(&vector["range"]).chain(rules) {
            let parsed = parse_vers_lenient(text(range)).unwrap();
            validate_vers_versions(&parsed).unwrap();
        }
    }
}

#[test]
fn pep440_specifier_vectors() {
    for vector in list(&read("vectors/pep440-specifiers.json")["vectors"]) {
        let answer = pep440_matches(text(&vector["version"]), text(&vector["specifier"]));
        assert_eq!(
            answer.ok(),
            vector["expected"].as_bool(),
            "{}",
            vector["id"]
        );
    }
}

#[test]
fn image_variant_vectors() {
    let vectors = read("vectors/image-variants.json");
    for image in list(&vectors["images"]) {
        let (name, tag) = (text(&image["name"]), text(&image["tag"]));
        let actual = image_variants::base_image_of(&format!("pkg:docker/library/{name}"), tag);
        if image["expected"].is_null() {
            assert_eq!(
                actual,
                serde_json::json!({ "status": "unknown" }),
                "{name}:{tag}"
            );
            continue;
        }
        assert_eq!(actual["status"], "known", "{name}:{tag}");
        let found = serde_json::json!([actual["family"], actual["version"], actual["codename"]]);
        assert_eq!(found, image["expected"], "{name}:{tag}");
    }
    for entry in list(&vectors["codenames"]) {
        let found = image_variants::codename(text(&entry["family"]), text(&entry["name"]));
        assert_eq!(
            found.map_or(&Value::Null, |row| &row["version"]),
            &entry["version"],
            "{}",
            entry["name"]
        );
    }
}
