//! The E4 conformance vectors: compatibility, requirements, and the lifecycle consequences that need `timeline`.

use std::sync::Arc;

use serde_json::{Map, Value, json};
use velella_ebb::check::check;
use velella_ebb::check_core::CheckOptions;
use velella_ebb::compat::{bundled_compatibility_tables, create_compatibility_reader};
use velella_ebb::create::{EcosystemInput, create_ebb};
use velella_ebb::image_variants::base_image_of;
use velella_ebb::rule_match::Rule;
use velella_ebb::timeline::{TimelineOptions, timeline};

const ROOT: &str = concat!(env!("CARGO_MANIFEST_DIR"), "/../..");

fn read(path: &str) -> Value {
    let text = std::fs::read_to_string(format!("{ROOT}/{path}")).unwrap();
    serde_json::from_str(&text).unwrap()
}

fn list(value: &Value) -> &[Value] {
    let list = value.as_array().unwrap();
    assert!(!list.is_empty());
    list
}

fn text(value: &Value) -> &str {
    value.as_str().unwrap()
}

#[test]
fn compatibility_vectors() {
    let data = read("conformance/vectors/compat.json");
    assert_eq!(data["format"], "https://velella.sh/ebb/formats/compat.v1/");
    let reader = create_compatibility_reader(list(&data["tables"])).unwrap();
    for vector in list(&data["supports"]) {
        let answer = reader
            .supports(
                text(&vector["subject"]),
                text(&vector["version"]),
                text(&vector["runtime"]),
                text(&vector["runtimeVersion"]),
                None,
            )
            .unwrap();
        assert_eq!(answer["status"], vector["status"], "{vector}");
        assert_eq!(answer["row"]["kind"], vector["kind"], "{vector}");
        if let Some(row) = answer.get("row") {
            assert!(text(&row["source"]["url"]).starts_with("https://"));
        }
    }
    for vector in list(&data["firstSupporting"]) {
        let answer = reader
            .first_supporting(
                text(&vector["subject"]),
                text(&vector["runtime"]),
                text(&vector["runtimeVersion"]),
                None,
            )
            .unwrap();
        assert_eq!(answer["status"], vector["status"], "{vector}");
        assert_eq!(answer["version"], vector["version"], "{vector}");
    }
    let requirements = reader
        .requirements_of("pkg:maven/org.example/build-tool", "1.0.0")
        .unwrap();
    assert_eq!(list(&requirements[0]["requires"]).len(), 2);
}

/// `conformance/adapters/requirements-js.ts`.
fn lifecycle_answer(vector: &Value) -> Value {
    let query = &vector["query"];
    let purl = text(&query["purl"]);
    let rules = list(&vector["rules"]).to_vec();
    let reader = create_ebb(vec![EcosystemInput::Rules(rules)], None).unwrap();
    let as_of = CheckOptions::on(query["asOf"].as_str());
    let result = reader
        .check(purl, query["version"].as_str(), &as_of)
        .unwrap();
    let known = reader.rules_for(purl, None).unwrap();
    let mut answer = Map::new();
    for key in ["status", "coverage", "reason"] {
        if let Some(value) = result.get(key) {
            answer.insert(key.to_owned(), value.clone());
        }
    }
    let matches: Vec<Value> = result["matches"]
        .as_array()
        .unwrap()
        .iter()
        .map(|found| {
            let id = text(&found["ruleId"]);
            let rule = vector["rules"]
                .as_array()
                .unwrap()
                .iter()
                .find(|rule| rule["id"] == id && known.iter().any(|known| known.id == id))
                .unwrap();
            json!({
                "ruleId": id,
                "sources": found["sources"],
                "reviewedAt": found["reviewedAt"],
                "confidence": rule["confidence"],
                "confidenceNote": rule["confidenceNote"],
                "derivedConfidence":
                    if rule.get("confidence").is_none() { found["confidence"].clone() } else { Value::Null },
            })
        })
        .collect();
    answer.insert("matches".to_owned(), matches.into());
    answer.into()
}

#[test]
fn requirement_vectors() {
    let vectors = read("conformance/vectors/requirements.json");
    for vector in list(&vectors) {
        let query = &vector["query"];
        let answer = match text(&query["operation"]) {
            "lifecycle" => lifecycle_answer(vector),
            "compatibility" => create_compatibility_reader(list(&vector["tables"]))
                .unwrap()
                .supports(
                    text(&query["purl"]),
                    text(&query["version"]),
                    text(&query["runtimePurl"]),
                    text(&query["runtimeVersion"]),
                    None,
                )
                .unwrap(),
            "image" => {
                let mut image = base_image_of(text(&query["purl"]), text(&query["tag"]));
                image.as_object_mut().unwrap().remove("source");
                image
            }
            other => panic!("unknown operation {other}"),
        };
        assert_eq!(answer, vector["expected"], "{}", vector["id"]);
    }
}

/// The two vectors `e3_vectors.rs` could only cover through `check`.
#[test]
fn lifecycle_consequences_timeline_vectors() {
    let vectors = read("conformance/vectors/lifecycle-consequences.json");
    let vector = |id: &str| {
        list(&vectors)
            .iter()
            .find(|vector| vector["id"] == id)
            .unwrap()
    };
    let at = |purl: &str, version: &str, as_of: &str, rules: Option<&[Arc<Rule>]>| {
        let options = TimelineOptions {
            as_of: Some(as_of),
            rules,
        };
        timeline(purl, Some(version), &options).unwrap()
    };

    let surfaces = vector("same-evaluator-surfaces");
    let input = &surfaces["input"];
    let (purl, version, as_of) = (
        text(&input["purl"]),
        text(&input["version"]),
        text(&input["asOf"]),
    );
    let document = at(purl, version, as_of, None);
    assert_eq!(
        document["schemaVersion"],
        surfaces["expected"]["schemaVersion"]
    );
    let positive = read("tests/conformance/lifecycle-consequences/positive.json");
    assert_eq!(document.to_string(), positive.to_string());
    let checked = check(purl, Some(version), &CheckOptions::on(Some(as_of))).unwrap();
    let consequences = &checked["matches"][0]["consequences"];
    for key in ["milestones", "operations"] {
        assert_eq!(consequences[key], document[key], "{key}");
    }

    let revision = vector("stable-order-ties-and-revision");
    assert_eq!(revision["expected"]["unaffectedEventsStable"], true);
    let fixture = read(text(&revision["input"]["fixture"]));
    let mut original = fixture["rules"][0].clone();
    original["id"] = "example.precision".into();
    original["purl"] = "pkg:generic/precision-service".into();
    let source = original["consequences"][0]["source"].clone();
    let milestone = |id: &str, event: &str, operation: &str, scope: &str, date: &str| {
        json!({
            "id": id, "event": event, "operation": operation, "scope": scope,
            "date": date, "datePrecision": "day", "projection": "documented", "source": source,
        })
    };
    let mut range = milestone("range", "shutdown", "invoke", "api", "2027-05-01");
    range.as_object_mut().unwrap().remove("date");
    range["range"] = json!({ "from": "2027-05-01", "to": "2027-05-10" });
    range["datePrecision"] = "range".into();
    let mut month = milestone("month", "billing", "use", "account", "2027-05");
    month["datePrecision"] = "month".into();
    original["consequences"] = json!([
        range,
        month,
        milestone("day-a", "deprecation", "use", "runtime", "2027-05-01"),
        milestone("day-b", "update-block", "update", "function", "2027-05-01"),
    ]);
    let mut revised = original.clone();
    revised["consequences"][2]["date"] = "2027-05-02".into();

    let as_of = text(&revision["input"]["asOf"]);
    let answers = |rule: &Value| {
        let rules = [Rule::from_value(rule).unwrap()];
        let purl = text(&rule["purl"]);
        let document = at(purl, "1.0.0", as_of, Some(&rules));
        let checked = create_ebb(vec![EcosystemInput::Rules(vec![rule.clone()])], None)
            .unwrap()
            .check(purl, Some("1.0.0"), &CheckOptions::on(Some(as_of)))
            .unwrap();
        (document, checked)
    };
    let (document, checked) = answers(&original);
    let (revised_document, revised_checked) = answers(&revised);
    let ids: Vec<&str> = list(&document["milestones"])
        .iter()
        .map(|m| text(&m["id"]))
        .collect();
    assert_eq!(
        ids,
        ["day-a", "day-b", "month", "range"].map(|id| format!("example.precision:{id}"))
    );
    for id in &ids[1..] {
        let of = |document: &Value| {
            list(&document["milestones"])
                .iter()
                .find(|m| m["id"] == *id)
                .cloned()
        };
        assert_eq!(of(&revised_document), of(&document), "{id}");
    }
    for key in ["status", "asOf", "version"] {
        assert_eq!(revised_checked[key], checked[key], "{key}");
    }
    for key in [
        "ruleId",
        "event",
        "date",
        "datePrecision",
        "daysLeft",
        "replacement",
        "sources",
    ] {
        assert_eq!(
            revised_checked["matches"][0][key], checked["matches"][0][key],
            "{key}"
        );
    }
}

/// `compat.rs` lists the bundled tables by hand.
#[test]
fn every_compatibility_table_is_bundled() {
    let mut names: Vec<String> = std::fs::read_dir(format!("{ROOT}/registry/tables"))
        .unwrap()
        .map(|entry| entry.unwrap().file_name().into_string().unwrap())
        .filter(|name| name.ends_with(".compat.json"))
        .collect();
    names.sort();
    let tables: Vec<Value> = names
        .iter()
        .map(|name| read(&format!("registry/tables/{name}")))
        .collect();
    assert_eq!(bundled_compatibility_tables().unwrap(), tables);
}
