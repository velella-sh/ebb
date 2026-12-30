//! Replays what the TypeScript modules answered (`rust/record-e1.mjs`). Set `EBB_E1_CASES` for a larger fuzz run.

use serde_json::{Value, json};
use std::collections::BTreeMap;
use std::path::{Path, PathBuf};
use velella_ebb::errors::EbbError;
use velella_ebb::product_name::{self, ProductRecord};
use velella_ebb::purl::{self, PackageUrl};
use velella_ebb::types::registry::{Registry, RegistryRule};
use velella_ebb::vers::{self, pep440, semver};
use velella_ebb::{cpe, image_variants, line_index, line_states, purl_alias};

fn root() -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR")).join("../..")
}

fn rules() -> Vec<RegistryRule> {
    let mut paths: Vec<PathBuf> = std::fs::read_dir(root().join("registry"))
        .unwrap()
        .map(|entry| entry.unwrap().path())
        .filter(|path| {
            path.extension()
                .is_some_and(|extension| extension == "json")
        })
        .collect();
    paths.sort();
    paths
        .into_iter()
        .filter_map(|path| {
            let value: Value = serde_json::from_slice(&std::fs::read(&path).unwrap()).unwrap();
            (value["schemaVersion"] == "ebb.registry.v2").then(|| {
                serde_json::from_value::<Registry>(value)
                    .unwrap_or_else(|error| panic!("{}: {error}", path.display()))
                    .rules
            })
        })
        .flatten()
        .collect()
}

fn base64(text: &str) -> Vec<u8> {
    let (mut bits, mut count, mut out) = (0u32, 0, Vec::new());
    for byte in text.bytes().filter(|byte| *byte != b'=') {
        let value = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/"
            .iter()
            .position(|known| *known == byte)
            .unwrap();
        bits = (bits << 6) | value as u32;
        count += 6;
        if count >= 8 {
            count -= 8;
            out.push((bits >> count) as u8);
        }
    }
    out
}

fn answer<T: serde::Serialize>(result: Result<T, EbbError>) -> Value {
    match result {
        Ok(value) => json!({ "ok": value }),
        Err(error) => json!({ "err": [error.code, error.message] }),
    }
}

fn ok<T: serde::Serialize>(value: T) -> Value {
    json!({ "ok": value })
}

fn package_url(value: &Value) -> PackageUrl {
    let text = |key: &str| value[key].as_str().map(str::to_owned);
    PackageUrl {
        kind: text("type").unwrap_or_default(),
        namespace: text("namespace"),
        name: text("name").unwrap_or_default(),
        version: text("version"),
        qualifiers: value["qualifiers"].as_object().map(|map| {
            map.iter()
                .map(|(key, value)| (key.clone(), value.as_str().unwrap().to_owned()))
                .collect()
        }),
        subpath: text("subpath"),
    }
}

fn evaluate(op: &str, args: &[Value], products: &[ProductRecord]) -> Value {
    let arg = |index: usize| args[index].as_str().unwrap();
    match op {
        "parsePurl" => answer(purl::parse_purl(arg(0))),
        "normalizePurl" => answer(purl::normalize_purl(arg(0))),
        "purlIdentity" => answer(purl::purl_identity(arg(0))),
        "supportContextQualifiers" => {
            answer(purl::parse_purl(arg(0)).map(|parsed| purl::support_context_qualifiers(&parsed)))
        }
        "alias" => ok([
            purl_alias::registered_rule_alias(arg(0)),
            purl_alias::generic_rule_alias(arg(0)),
        ]),
        "formatPurl" => answer(purl::format_purl(&package_url(&args[0]))),
        "parseVers" => answer(vers::parse_vers(arg(0))),
        "parseVersLenient" => answer(vers::parse_vers_lenient(arg(0))),
        "normalizeVers" => answer(vers::normalize_vers(arg(0))),
        "validateVers" => {
            answer(vers::parse_vers(arg(0)).and_then(|range| vers::validate_vers_versions(&range)))
        }
        "compare" => {
            answer(vers::version_scheme(arg(0)).and_then(|scheme| (scheme.compare)(arg(1), arg(2))))
        }
        "versContains" => answer(vers::vers_contains_str(arg(0), arg(1))),
        "semverRelease" => answer(semver::semver_release(arg(0))),
        "strictSemver" => ok((
            semver::is_valid_strict_semver(arg(0)),
            semver::compare_strict_semver(arg(0), arg(1)).ok(),
        )),
        "pep440Prerelease" => answer(pep440::pep440_prerelease(arg(0))),
        "releaseLineOf" => ok(line_states::release_line_of(arg(0))),
        "pep440Matches" => answer(pep440::pep440_matches(arg(0), arg(1))),
        "pep440Prereleases" => {
            answer(pep440::compile_pep440(arg(0)).map(|compiled| compiled.prereleases))
        }
        "cpeFields" => ok(cpe::cpe_fields(arg(0))),
        "resolveCpe" => ok(cpe::resolve_cpe(arg(0))),
        "isCpeInput" => ok(cpe::is_cpe_input(arg(0))),
        "normalizeProductKey" => ok(product_name::normalize_product_key(arg(0))),
        "productNameQuery" => ok(product_name::product_name_query(arg(0))),
        "rank" => ok(product_name::rank_products_for_name(arg(0), products)
            .iter()
            .map(|product| &product.purl)
            .collect::<Vec<_>>()),
        "baseImageOf" => ok(image_variants::base_image_of(arg(0), arg(1))),
        "codename" => ok(image_variants::codename(arg(0), arg(1))),
        "nextCodename" => ok(image_variants::next_codename(arg(0), arg(1))),
        "checkLineState" => {
            let rows: Vec<line_states::ReleaseLineState> = args[0]
                .as_array()
                .unwrap()
                .iter()
                .map(|row| {
                    let text = |key: &str| row[key].as_str().unwrap().to_owned();
                    line_states::ReleaseLineState {
                        purl: text("purl"),
                        line: text("line"),
                        state: text("state"),
                        date: text("date"),
                        url: text("url"),
                        observed: text("observed"),
                    }
                })
                .collect();
            ok(line_states::check_line_state(
                Some(&rows),
                args[1].as_str(),
                arg(2),
                args[3].as_str(),
            ))
        }
        "lineIndex" => match line_index::open_line_index(&base64(arg(0))) {
            Err(error) => answer::<()>(Err(error)),
            Ok(opened) => ok((
                &opened.observed,
                args[1]
                    .as_array()
                    .unwrap()
                    .iter()
                    .map(|id| answer(opened.lookup(id.as_str().unwrap())))
                    .collect::<Vec<_>>(),
            )),
        },
        _ => panic!("unknown operation {op}"),
    }
}

#[test]
fn typescript_and_rust_answer_the_same() {
    let path = std::env::var_os("EBB_E1_CASES").map_or_else(
        || root().join("crates/ebb/tests/fixtures/e1.jsonl"),
        PathBuf::from,
    );
    let text = std::fs::read_to_string(&path).unwrap();
    let products = product_name::products_from_rules(&rules()).unwrap();
    let mut failures: BTreeMap<String, (usize, String)> = BTreeMap::new();
    let mut total = 0;
    for line in text.lines() {
        total += 1;
        let (op, args, expected): (String, Vec<Value>, Value) = serde_json::from_str(line).unwrap();
        let actual = match op.as_str() {
            "products" => {
                let all: Vec<String> = products
                    .iter()
                    .map(|p| {
                        // `Array.join` prints nested arrays with commas and null as nothing.
                        [
                            p.id.clone(),
                            p.purl.clone(),
                            p.name.clone(),
                            p.ecosystems.join(","),
                            p.aliases.iter().cloned().collect::<Vec<_>>().join(","),
                            p.legacy_name.clone().unwrap_or_default(),
                            product_name::product_version_scope_count(p).to_string(),
                        ]
                        .join("\u{1}")
                    })
                    .collect();
                let step = if expected["ok"].as_array().unwrap().len() == all.len() {
                    1
                } else {
                    97
                };
                ok(all.iter().step_by(step).collect::<Vec<_>>())
            }
            "productOrder" => ok(products
                .iter()
                .map(|p| p.purl.as_str())
                .collect::<Vec<_>>()
                .join("\n")
                .encode_utf16()
                .count()),
            _ => evaluate(&op, &args, &products),
        };
        if actual != expected {
            let (ts, rs) = (expected.to_string(), actual.to_string());
            let at = ts
                .bytes()
                .zip(rs.bytes())
                .take_while(|(a, b)| a == b)
                .count();
            let window = |text: &str| {
                let from = text.floor_char_boundary(at.saturating_sub(150));
                text[from..text.floor_char_boundary(at + 150)].to_owned()
            };
            let args = serde_json::to_string(&args).unwrap_or_default();
            let args = &args[..args.floor_char_boundary(200)];
            let seen = format!(
                "args {args}\n  TypeScript {}\n  Rust       {}",
                window(&ts),
                window(&rs)
            );
            failures.entry(op).or_insert((0, seen)).0 += 1;
        }
    }
    let report: Vec<String> = failures
        .iter()
        .map(|(op, (count, first))| format!("{op}: {count} differ, first:\n  {first}"))
        .collect();
    assert!(report.is_empty(), "{total} cases\n{}", report.join("\n"));
    println!("{total} cases agree");
}
