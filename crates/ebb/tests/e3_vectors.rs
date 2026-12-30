//! The conformance vectors of package E3, unmodified, answered as `conformance/adapters/ebb-js.ts` answers them.
//! `EBB_SCALE_DIR` also runs the 100,000-rule scale profile (`node rust/record-e3.mjs --scale <directory>`).

use std::collections::{HashMap, HashSet};
use std::path::Path;
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};

use serde_json::{Map, Value, json};
use velella_ebb::as_of::as_of;
use velella_ebb::check_core::{CheckOptions, check, check_range};
use velella_ebb::create::{EbbInstance, EcosystemInput, create_ebb};
use velella_ebb::data::load::{BUNDLED_ECOSYSTEMS, purl_to_ecosystems, set_data_loader};
use velella_ebb::data::loader::DataLoader;
use velella_ebb::errors::{EbbError, EbbErrorCode};
use velella_ebb::predict::{predict_eol_in, prediction_for_version};
use velella_ebb::purl::{normalize_purl, purl_identity};
use velella_ebb::registry::LIFECYCLE_EVENT_PRECEDENCE;
use velella_ebb::rule_match::Rule;

/// The data loader is global: one test drives it at a time.
fn exclusive() -> MutexGuard<'static, ()> {
    static LOADER: Mutex<()> = Mutex::new(());
    LOADER.lock().unwrap_or_else(PoisonError::into_inner)
}

struct Documents(HashMap<String, Arc<Value>>);

/// The documents with the exact owners of each identity, as the bundled data has them.
struct Owned(Documents, HashMap<String, Vec<String>>);

impl DataLoader for Owned {
    fn read(&self, path: &str) -> Result<Arc<Value>, EbbError> {
        self.0.read(path)
    }

    fn registry_owners(&self, identity: &str) -> Option<Vec<String>> {
        self.1.get(identity).cloned()
    }

    fn has_registry_owners(&self) -> bool {
        true
    }
}

impl DataLoader for Documents {
    fn read(&self, path: &str) -> Result<Arc<Value>, EbbError> {
        if let Some(found) = self.0.get(path) {
            return Ok(found.clone());
        }
        let name = path
            .strip_prefix("registry/")
            .and_then(|path| path.strip_suffix(".json"))
            .filter(|name| BUNDLED_ECOSYSTEMS.contains(name))
            .ok_or_else(|| EbbError::plain(EbbErrorCode::Internal, format!("no {path}")))?;
        Ok(Arc::new(
            json!({ "schemaVersion": "ebb.registry.v2", "ecosystem": name, "rules": [] }),
        ))
    }
}

/// Loads rules, grouped into the registry of their ecosystem, with package-wide observations.
fn load(rules: &Value, unmaintained: &Value) {
    let mut documents: HashMap<String, Value> = HashMap::new();
    fn document<'a>(documents: &'a mut HashMap<String, Value>, name: &str) -> &'a mut Value {
        documents
            .entry(format!("registry/{name}.json"))
            .or_insert_with(
                || json!({ "schemaVersion": "ebb.registry.v2", "ecosystem": name, "rules": [] }),
            )
    }
    for rule in list_or_empty(rules) {
        let entry = document(&mut documents, text(&rule["ecosystem"]));
        entry["rules"].as_array_mut().unwrap().push(rule.clone());
    }
    for row in list_or_empty(unmaintained) {
        let entry = document(&mut documents, &purl_to_ecosystems(text(&row["purl"]))[0]);
        let entry = entry.as_object_mut().unwrap();
        let rows = entry.entry("unmaintained").or_insert_with(|| json!([]));
        rows.as_array_mut().unwrap().push(row.clone());
    }
    set_data_loader(Arc::new(Documents(
        documents
            .into_iter()
            .map(|(path, value)| (path, Arc::new(value)))
            .collect(),
    )));
}

fn read(path: &str) -> Value {
    let full = Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("../..")
        .join(path);
    serde_json::from_slice(&std::fs::read(&full).unwrap()).unwrap()
}

fn list(value: &Value) -> &Vec<Value> {
    let list = value.as_array().unwrap();
    assert!(!list.is_empty());
    list
}

fn list_or_empty(value: &Value) -> &[Value] {
    value.as_array().map_or(&[], Vec::as_slice)
}

fn text(value: &Value) -> &str {
    value.as_str().unwrap()
}

fn rules_of(rules: &[Value]) -> Vec<Arc<Rule>> {
    rules.iter().map(|r| Rule::from_value(r).unwrap()).collect()
}

fn answer(vector: &Value) -> Value {
    let query = &vector["query"];
    let identity = purl_identity(&normalize_purl(text(&query["purl"])).unwrap()).unwrap();
    let rules = list_or_empty(&vector["rules"]);
    let unmaintained = list_or_empty(&vector["unmaintained"]);
    let pair = |from: &str, to: &str| {
        list_or_empty(&vector["aliases"])
            .iter()
            .find(|pair| pair[from] == identity.as_str())
            .map(|pair| text(&pair[to]).to_owned())
    };
    let stored = if rules
        .iter()
        .chain(unmaintained)
        .any(|r| r["purl"] == identity.as_str())
    {
        identity.clone()
    } else {
        pair("canonical", "purl")
            .or_else(|| pair("purl", "canonical"))
            .unwrap_or_else(|| identity.clone())
    };
    let profile = |name: &str| list_or_empty(&vector["profiles"]).iter().any(|p| p == name);
    let historical = query["historical"] == true;
    let date = text(&query["asOf"]);
    let version = text(&query["version"]);
    let visible: Vec<&Value> = rules
        .iter()
        .filter(|rule| {
            rule["purl"] == stored.as_str()
                && (!historical || text(&rule["provenance"]["observedAt"]) <= date)
        })
        .collect();
    load(&vector["rules"], &vector["unmaintained"]);
    let found = if historical {
        as_of(date, Some(rules_of(rules))).and_then(|client| client.check(&stored, version))
    } else {
        check(&stored, Some(version), &CheckOptions::on(Some(date)))
    };
    let result = match found {
        Ok(result) => result,
        Err(error) => {
            assert!(
                matches!(
                    error.code,
                    EbbErrorCode::InvalidDate | EbbErrorCode::InvalidVersion
                ),
                "{}: {error}",
                vector["id"]
            );
            let mut response = json!({
                "status": error.code.as_str(), "event": null, "deadline": null, "matchedRuleIds": [],
            });
            if vector["predictions"].is_array() {
                response["prediction"] = Value::Null;
            }
            if profile("replacements") {
                response["replacements"] = json!([]);
            }
            return response;
        }
    };
    let by_id: HashMap<&str, &Value> = list_or_empty(&result["matches"])
        .iter()
        .map(|found| (text(&found["ruleId"]), found))
        .collect();
    let event = |rule: &Value| {
        let effective = &by_id[text(&rule["id"])]["event"];
        if historical && rule["event"] == "scheduled-end-of-life" && effective == "end-of-life" {
            text(effective).to_owned()
        } else {
            text(&rule["event"]).to_owned()
        }
    };
    let mut matched: Vec<&Value> = visible
        .iter()
        .copied()
        .filter(|rule| by_id.contains_key(text(&rule["id"])))
        .collect();
    matched.sort_by_key(|rule| {
        let event = event(rule);
        let rank = LIFECYCLE_EVENT_PRECEDENCE
            .iter()
            .position(|e| e.as_str() == event);
        let day = by_id[text(&rule["id"])]["date"].as_str();
        (rank, day.unwrap_or("9999-99-99").to_owned())
    });
    let first = matched.first();
    let mut response = Map::new();
    let status = if first.is_some() {
        "affected"
    } else if result["reason"].is_string() || visible.is_empty() {
        "unknown"
    } else {
        "no-match"
    };
    response.insert("status".into(), status.into());
    response.insert("event".into(), json!(first.map(|rule| event(rule))));
    let deadline = first.map(|rule| by_id[text(&rule["id"])]["date"].clone());
    response.insert("deadline".into(), json!(deadline));
    let ids: Vec<&Value> = matched.iter().map(|rule| &rule["id"]).collect();
    response.insert("matchedRuleIds".into(), json!(ids));
    for key in ["reason", "unmaintainedEvidence"] {
        if !result[key].is_null() {
            response.insert(key.into(), result[key].clone());
        }
    }
    if first.is_some() && stored != identity {
        response.insert("matchedVia".into(), "alias".into());
    }
    if profile("replacements") {
        let items = first
            .map(|rule| list_or_empty(&by_id[text(&rule["id"])]["replacements"]))
            .unwrap_or_default();
        let items: Vec<Value> = items
            .iter()
            .map(|item| {
                let mut out = item.as_object().unwrap().clone();
                out.retain(|key, _| ["purl", "kind", "vers"].contains(&key.as_str()));
                out.into()
            })
            .collect();
        response.insert("replacements".into(), items.into());
    }
    if vector["predictions"].is_array() {
        let candidates: Vec<Value> = list_or_empty(&vector["predictions"])
            .iter()
            .filter(|p| p["purl"] == identity.as_str())
            .cloned()
            .collect();
        let owned: Vec<Value> = visible.iter().copied().cloned().collect();
        let prediction = prediction_for_version(&candidates, &rules_of(&owned), version).unwrap();
        let prediction = prediction.map(|found| {
            let mut out = json!({ "kind": "predicted" });
            for (key, value) in found["predictedEnd"].as_object().unwrap() {
                out[key] = value.clone();
            }
            out["confidence"] = found["confidence"].clone();
            out
        });
        response.insert("prediction".into(), json!(prediction));
    }
    response.into()
}

#[test]
fn consumer_vectors() {
    let _guard = exclusive();
    let mut checked = 0;
    for name in [
        "matching",
        "events",
        "dates",
        "replacements",
        "predictions",
        "unmaintained",
        "aliases",
        "vers-edges",
    ] {
        for vector in list(&read(&format!("conformance/vectors/{name}.json"))) {
            assert_eq!(
                answer(vector),
                vector["expected"],
                "{name} {}",
                vector["id"]
            );
            checked += 1;
        }
    }
    assert!(checked > 100, "{checked}");
}

fn instance(rules: &Value) -> EbbInstance {
    create_ebb(vec![EcosystemInput::Rules(list(rules).clone())], None).unwrap()
}

#[test]
fn evidence_vectors() {
    for vector in list(&read("conformance/vectors/evidence.json")) {
        let query = &vector["query"];
        assert_eq!(query["operation"], "lifecycle");
        let reader = instance(&vector["rules"]);
        let (purl, version) = (text(&query["purl"]), text(&query["version"]));
        let options = CheckOptions::on(query["asOf"].as_str());
        let result = reader.check(purl, Some(version), &options).unwrap();
        let known = reader.rules_for(purl, None).unwrap();
        let matches: Vec<Value> = list_or_empty(&result["matches"])
            .iter()
            .map(|found| {
                let rule = known
                    .iter()
                    .find(|rule| found["ruleId"] == rule.id.as_str())
                    .unwrap();
                let stated = &rule.raw["confidence"];
                json!({
                    "ruleId": found["ruleId"],
                    "sources": found["sources"],
                    "reviewedAt": found["reviewedAt"],
                    "confidence": stated,
                    "confidenceNote": rule.raw["confidenceNote"],
                    "derivedConfidence":
                        if stated.is_null() { found["confidence"].clone() } else { Value::Null },
                })
            })
            .collect();
        let mut response = json!({ "status": result["status"], "matches": matches });
        for key in ["coverage", "reason"] {
            if !result[key].is_null() {
                response[key] = result[key].clone();
            }
        }
        assert_eq!(response, vector["expected"], "{}", vector["id"]);
    }
}

#[test]
fn cpe_vectors_give_the_expected_verdict_rules() {
    let mut checked = 0;
    for vector in list(&read("conformance/cpe/vectors.json")) {
        if !vector["rules"].is_array() {
            continue;
        }
        let cpe = text(&vector["cpe"]);
        let result = instance(&vector["rules"])
            .check(cpe, None, &CheckOptions::default())
            .unwrap();
        let ids: Vec<&Value> = list_or_empty(&result["matches"])
            .iter()
            .map(|found| &found["ruleId"])
            .collect();
        assert_eq!(
            json!(ids),
            vector["expected"]["matchedRuleIds"],
            "{}",
            vector["id"]
        );
        checked += 1;
    }
    assert!(checked > 0);
}

#[test]
fn range_vectors() {
    let _guard = exclusive();
    for vector in list(&read("conformance/vectors/range.json")) {
        let purl = text(&vector["purl"]);
        let kind = &purl["pkg:".len()..purl.find('/').unwrap()];
        let ecosystem = match kind {
            "pypi" => "python",
            "maven" => "java",
            other => other,
        };
        let rules: Vec<Value> = vector["rules"]
            .as_array()
            .unwrap()
            .iter()
            .enumerate()
            .map(|(index, vers)| {
                json!({
                    "id": format!("fixture.range.{index}"), "ecosystem": ecosystem, "purl": purl,
                    "vers": vers, "event": "end-of-life", "title": "Synthetic rule",
                    "summary": "Fixture for range verdicts.", "severity": "low",
                    "deadline": "2025-01-01",
                    "sources": [{ "title": "Fixture evidence", "url": "https://example.test/policy",
                        "accessedAt": "2024-01-01" }],
                    "provenance": { "observedAt": "2024-01-01", "reviewedAt": "2024-01-01",
                        "reviewer": "fixture", "method": "manual" },
                })
            })
            .collect();
        load(&json!(rules), &Value::Null);
        let result = check_range(purl, text(&vector["range"]), &CheckOptions::default()).unwrap();
        let overlaps: Vec<&Value> = list_or_empty(&result["matches"])
            .iter()
            .map(|found| &found["overlap"])
            .collect();
        assert_eq!(
            json!({ "status": result["status"], "overlaps": overlaps }),
            vector["expected"],
            "{}",
            vector["id"]
        );
    }
}

#[test]
fn predict_vectors() {
    let _guard = exclusive();
    set_data_loader(Arc::new(
        velella_ebb::data_source::get_active_data_sync().unwrap(),
    ));
    let fixture = read("conformance/vectors/predict.json");
    for vector in list(&fixture["vectors"]) {
        let found = predict_eol_in(
            &fixture["table"],
            text(&vector["purl"]),
            text(&vector["version"]),
        )
        .unwrap();
        assert_eq!(json!(found), vector["expected"], "{}", vector["spec"]);
    }
}

#[test]
fn lifecycle_consequences_vectors() {
    let _guard = exclusive();
    let vectors = read("conformance/vectors/lifecycle-consequences.json");
    let fixtures = "tests/conformance/lifecycle-consequences";
    let fixture = read(&format!("{fixtures}/rules.json"));
    let cases = read(&format!("{fixtures}/cases.json"));
    let status = |date: &str| {
        let client = as_of(date, Some(rules_of(list(&fixture["rules"])))).unwrap();
        client
            .check(text(&cases["purl"]), text(&cases["version"]))
            .unwrap()["matches"][0]["consequences"]["operations"]
            .clone()
    };
    for vector in list(&vectors) {
        let (input, expected) = (&vector["input"], &vector["expected"]);
        if let Some(wanted) = expected["operationStatuses"].as_array() {
            let mut seen = HashSet::new();
            for case in list(&cases["cases"]) {
                let operations = status(text(&case["asOf"]));
                for operation in list(&operations) {
                    let key = format!(
                        "{}/{}",
                        text(&operation["operation"]),
                        text(&operation["scope"])
                    );
                    assert_eq!(
                        operation["status"], case["statuses"][&key],
                        "{}",
                        case["id"]
                    );
                    seen.insert(text(&operation["status"]).to_owned());
                }
            }
            for status in wanted {
                assert!(seen.contains(text(status)), "{status}");
            }
        } else if input["purl"].is_string() {
            set_data_loader(Arc::new(
                velella_ebb::data_source::get_active_data_sync().unwrap(),
            ));
            let options = CheckOptions::on(input["asOf"].as_str());
            let result = check(text(&input["purl"]), input["version"].as_str(), &options).unwrap();
            let milestones = list(&result["matches"][0]["consequences"]["milestones"]);
            let events: Vec<&Value> = milestones.iter().map(|m| &m["event"]).collect();
            if expected["events"].is_array() {
                assert_eq!(json!(events), expected["events"]);
            }
            for absent in list_or_empty(&expected["absentEvents"]) {
                assert!(!events.contains(&absent), "{absent}");
            }
        }
        // `stable-order-ties-and-revision` and the wire `schemaVersion` come from `timeline` (package E4).
    }
}

#[test]
fn scale_profile() {
    let Ok(directory) = std::env::var("EBB_SCALE_DIR") else {
        return;
    };
    let _guard = exclusive();
    let mut documents = HashMap::new();
    let mut vectors = Value::Null;
    for entry in std::fs::read_dir(directory).unwrap() {
        let path = entry.unwrap().path();
        let value: Value = serde_json::from_slice(&std::fs::read(&path).unwrap()).unwrap();
        let name = path.file_stem().unwrap().to_str().unwrap();
        if name == "vectors" {
            vectors = value;
        } else {
            documents.insert(format!("registry/{name}.json"), Arc::new(value));
        }
    }
    let mut owners: HashMap<String, Vec<String>> = HashMap::new();
    for document in documents.values() {
        for rule in list_or_empty(&document["rules"]) {
            let list = owners.entry(text(&rule["purl"]).to_owned()).or_default();
            let ecosystem = text(&document["ecosystem"]).to_owned();
            if !list.contains(&ecosystem) {
                list.push(ecosystem);
            }
        }
    }
    set_data_loader(Arc::new(Owned(Documents(documents), owners)));
    let started = std::time::Instant::now();
    for vector in list(&vectors["vectors"]) {
        let query = &vector["query"];
        let result = check(
            text(&query["purl"]),
            query["version"].as_str(),
            &CheckOptions::on(query["asOf"].as_str()),
        )
        .unwrap();
        let expected = &vector["expected"];
        let found = list_or_empty(&result["matches"])
            .iter()
            .find(|found| found["ruleId"] == expected["matchedRuleIds"][0]);
        let found = found.unwrap_or_else(|| panic!("{}: {result}", vector["id"]));
        assert_eq!(found["date"], expected["deadline"], "{}", vector["id"]);
    }
    println!(
        "scale: {} vectors in {:?}",
        list(&vectors["vectors"]).len(),
        started.elapsed()
    );
}
