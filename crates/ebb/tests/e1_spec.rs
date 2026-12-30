//! The upstream purl-spec and vers-spec suites, run as `tests/purl/spec.test.ts` and `tests/vers/spec.test.ts`
//! run them. The fixtures are read unmodified.

use serde_json::{Value, json};
use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};
use velella_ebb::purl::{self, PackageUrl};
use velella_ebb::vers;

fn tests() -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR")).join("../../tests")
}

fn read(path: &Path) -> Value {
    serde_json::from_slice(&std::fs::read(path).unwrap()).unwrap()
}

fn json_files(directory: &Path, out: &mut Vec<PathBuf>) {
    for entry in std::fs::read_dir(directory).unwrap() {
        let path = entry.unwrap().path();
        if path.is_dir() {
            json_files(&path, out);
        } else if path
            .extension()
            .is_some_and(|extension| extension == "json")
        {
            out.push(path);
        }
    }
}

fn inconsistencies(path: &str) -> HashMap<String, Value> {
    read(&tests().join(path))
        .as_array()
        .unwrap()
        .iter()
        .map(|entry| (entry["name"].as_str().unwrap().to_owned(), entry.clone()))
        .collect()
}

fn components(parsed: &PackageUrl) -> Value {
    json!({
        "type": parsed.kind,
        "namespace": parsed.namespace,
        "name": parsed.name,
        "version": parsed.version,
        "qualifiers": parsed.qualifiers,
        "subpath": parsed.subpath,
    })
}

fn from_components(input: &Value) -> PackageUrl {
    let text = |key: &str| input[key].as_str().map(str::to_owned);
    PackageUrl {
        kind: text("type").unwrap_or_default(),
        namespace: text("namespace"),
        name: text("name").unwrap_or_default(),
        version: text("version"),
        qualifiers: input["qualifiers"].as_object().map(|map| {
            map.iter()
                .map(|(key, value)| (key.clone(), value.as_str().unwrap().to_owned()))
                .collect()
        }),
        subpath: text("subpath"),
    }
}

fn purl_case(case: &Value) -> bool {
    let fails = case["expected_failure"] == true;
    let expected = &case["expected_output"];
    let input = case["input"].as_str().unwrap_or_default();
    match case["test_type"].as_str().unwrap() {
        "parse" => {
            let parsed = if case["test_group"] == "recommended" {
                purl::normalize_purl(input).and_then(|value| purl::parse_purl(&value))
            } else {
                purl::parse_purl(input)
            };
            // `Value` equality ignores key order, as the sorted comparison in TypeScript does.
            parsed.map_or(fails, |parsed| !fails && components(&parsed) == *expected)
        }
        "build" => purl::format_purl(&from_components(&case["input"]))
            .map_or(fails, |built| !fails && *expected == built),
        "validate" => {
            purl::normalize_purl(input).map_or(fails, |value| !fails && *expected == value)
        }
        _ => false,
    }
}

#[test]
fn official_purl_spec_suite() {
    let upstream = inconsistencies("purl/upstream-inconsistencies.json");
    let root = tests().join("purl/fixtures");
    let mut files = Vec::new();
    json_files(&root, &mut files);
    files.sort();
    let (mut total, mut failures, mut seen) = (0, Vec::new(), HashSet::new());
    for path in files {
        let relative = path
            .strip_prefix(&root)
            .unwrap()
            .to_string_lossy()
            .replace('\\', "/");
        let suite = read(&path);
        for (index, case) in suite["tests"].as_array().unwrap().iter().enumerate() {
            let name = format!(
                "{relative}[{index}]:{}",
                case["test_type"].as_str().unwrap()
            );
            total += 1;
            let agrees = purl_case(case);
            if upstream.contains_key(&name) {
                // The documented alternative: strict parse rejects the mixed-case key.
                let rejected =
                    purl::parse_purl(case["input"].as_str().unwrap_or_default()).is_err();
                if agrees || !rejected {
                    failures.push(name.clone());
                }
            } else if !agrees {
                failures.push(name.clone());
            }
            seen.insert(name);
        }
    }
    assert!(upstream.keys().all(|name| seen.contains(name)));
    assert!(
        total > 0 && failures.is_empty(),
        "{total} cases, failed: {failures:#?}"
    );
}

fn scheme_of(case: &Value) -> Option<String> {
    let input = &case["input"];
    let range = input.as_str().or_else(|| input["vers"].as_str());
    match range {
        Some(range) => range
            .strip_prefix("vers:")
            .and_then(|rest| rest.split_once('/'))
            .map(|(scheme, _)| scheme.to_lowercase()),
        None => ["input_scheme", "input_type", "scheme"]
            .iter()
            .find_map(|key| input[*key].as_str())
            .map(str::to_lowercase),
    }
}

fn versions(input: &Value) -> Vec<&str> {
    input["versions"]
        .as_array()
        .map(|list| list.iter().map(|value| value.as_str().unwrap()).collect())
        .unwrap_or_default()
}

fn sorted<'a>(mut list: Vec<&'a str>, scheme: &str) -> Result<Vec<&'a str>, String> {
    let compare = vers::version_scheme(scheme).map_err(|e| e.message)?.compare;
    let mut failure = None;
    list.sort_by(|a, b| match compare(a, b) {
        Ok(order) => order.cmp(&0),
        Err(error) => {
            failure = Some(error.message);
            std::cmp::Ordering::Equal
        }
    });
    failure.map_or(Ok(list), Err)
}

fn vers_case(case: &Value, scheme: &str) -> Result<bool, String> {
    let input = &case["input"];
    let expected = &case["expected_output"];
    let text = input.as_str().unwrap_or_default();
    let message = |error: velella_ebb::errors::EbbError| error.message;
    Ok(match case["test_type"].as_str().unwrap() {
        "parse" => {
            let parsed = if case["test_group"] == "recommended" {
                vers::parse_vers(&vers::normalize_vers(text).map_err(message)?)
            } else {
                vers::parse_vers(text)
            }
            .map_err(message)?;
            let constraints: Vec<Value> = parsed
                .constraints
                .iter()
                .map(|c| json!([c.comparator, c.version]))
                .collect();
            json!({ "type": parsed.scheme, "constraints": constraints }) == *expected
        }
        "validate" => *expected == vers::normalize_vers(text).map_err(message)?,
        "containment" => {
            let version = input["version"].as_str().unwrap();
            *expected
                == vers::vers_contains_str(input["vers"].as_str().unwrap(), version)
                    .map_err(message)?
        }
        "equality" => {
            let list = versions(input);
            let compare = vers::version_scheme(scheme).map_err(message)?.compare;
            *expected == (compare(list[0], list[1]).map_err(message)? == 0)
        }
        "comparison" => json!(sorted(versions(input), scheme)?) == *expected,
        _ => false,
    })
}

/// Ebb's spec-conforming behaviour for documented upstream fixture contradictions.
fn conforming_alternative(case: &Value, scheme: &str, kind: &str) -> bool {
    match kind {
        "nuget-prerelease-case" => {
            let Some(expected) = case["expected_output"].as_array() else {
                return false;
            };
            let Ok(list) = sorted(versions(&case["input"]), scheme) else {
                return false;
            };
            let compare = vers::version_scheme(scheme).unwrap().compare;
            list.len() == expected.len()
                && list.iter().zip(expected).all(|(version, want)| {
                    let want = want.as_str().unwrap();
                    version.to_lowercase() == want.to_lowercase() && compare(version, want) == Ok(0)
                })
        }
        "clause-5.4-invalid-range" => {
            let text = case["input"].as_str().unwrap_or_default();
            vers::parse_vers(text).is_err() && vers::normalize_vers(text).is_err()
        }
        _ => false,
    }
}

#[test]
fn official_vers_spec_suite() {
    let upstream = inconsistencies("vers/upstream-inconsistencies.json");
    let mut files = Vec::new();
    json_files(&tests().join("vers/fixtures"), &mut files);
    files.sort();
    let (mut total, mut failures) = (0, Vec::new());
    for path in files {
        let file = path.file_name().unwrap().to_string_lossy().into_owned();
        let suite = read(&path);
        for (index, case) in suite["tests"].as_array().unwrap().iter().enumerate() {
            let kind = case["test_type"].as_str().unwrap();
            let name = format!("{file}[{index}]:{kind}");
            let Some(scheme) = scheme_of(case).filter(|s| vers::has_version_scheme(s)) else {
                continue;
            };
            if kind == "from_native" {
                continue;
            }
            total += 1;
            let fails = case["expected_failure"] == true;
            let agrees = match vers_case(case, &scheme) {
                Ok(matched) => !fails && matched,
                Err(message) => {
                    fails
                        && case["expected_message"]
                            .as_str()
                            .is_none_or(|expected| message.contains(expected))
                }
            };
            let passed = match upstream.get(&name) {
                Some(entry) => {
                    !agrees
                        && conforming_alternative(case, &scheme, entry["kind"].as_str().unwrap())
                }
                None => agrees,
            };
            if !passed {
                failures.push(name);
            }
        }
    }
    assert!(
        total > 0 && failures.is_empty(),
        "{total} cases, failed: {failures:#?}"
    );
}
