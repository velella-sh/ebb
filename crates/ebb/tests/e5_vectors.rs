//! The E5 conformance vectors, unmodified. The adapters do what `conformance/adapters/sbom-js.ts` and
//! `tools/rules/lifecycle-declaration.ts` do around the library.

use std::sync::Arc;

use chrono::{DateTime, Utc};
use serde_json::{Map, Value, json};
use velella_ebb::check::check;
use velella_ebb::check_core::CheckOptions;
use velella_ebb::conformance::producer::check_producer;
use velella_ebb::data::load::set_data_loader;
use velella_ebb::data::loader::DataLoader;
use velella_ebb::data_bundle::sha256_hex;
use velella_ebb::data_source::{DataSourceOptions, configure_active_data};
use velella_ebb::errors::EbbError;
use velella_ebb::export::cle::{export_active_cle, export_cle};
use velella_ebb::registry::is_iso_date;
use velella_ebb::sbom::document::{
    PROFILE_PREFIX, prediction_from_property, prediction_from_statement,
};
use velella_ebb::sbom::index::{EnrichSbomOptions, SbomFormat, enrich_sbom};
use velella_ebb::validate::declaration::{
    DeclarationError, MILESTONE_NAMES, declaration_issue, declaration_reference,
    declaration_structure, expand_declaration, https, manifest_component,
};
use velella_ebb::validate::js::{parse, stringify};
use velella_ebb::validate::semantic::declaration_semantics;

fn vectors(name: &str) -> Vec<Value> {
    let path = format!(
        "{}/../../conformance/vectors/{name}.json",
        env!("CARGO_MANIFEST_DIR")
    );
    let text = std::fs::read_to_string(path).unwrap();
    parse(&text).unwrap().as_array().unwrap().clone()
}

fn text(value: &Value) -> &str {
    value.as_str().unwrap_or_default()
}

fn list(value: &Value) -> impl Iterator<Item = &Value> {
    value.as_array().into_iter().flatten()
}

/// Only the vector's rules.
struct Rules(Vec<Value>);

impl DataLoader for Rules {
    fn read(&self, path: &str) -> Result<Arc<Value>, EbbError> {
        let ecosystem = path
            .trim_start_matches("registry/")
            .trim_end_matches(".json");
        let rules: Vec<&Value> = self
            .0
            .iter()
            .filter(|rule| rule["ecosystem"] == ecosystem)
            .collect();
        Ok(Arc::new(json!({
            "schemaVersion": "ebb.registry.v2", "ecosystem": ecosystem, "rules": rules,
        })))
    }
}

fn use_rules(rules: &Value) {
    set_data_loader(Arc::new(Rules(list(rules).cloned().collect())));
}

fn finding(rule_id: &str, urls: Vec<Value>, replacement: Option<Value>) -> Value {
    let mut out = json!({ "ruleId": rule_id, "evidenceUrls": urls });
    if let Some(mut replacement) = replacement {
        if let Some(fields) = replacement.as_object_mut() {
            fields.shift_remove("ruleId");
        }
        out["replacement"] = replacement;
    }
    out
}

fn properties(document: &Value) -> impl Iterator<Item = &Vec<Value>> {
    list(&document["components"]).filter_map(|component| component["properties"].as_array())
}

fn read_cyclonedx(document: &Value) -> Vec<Value> {
    let name = |key: &str| format!("{PROFILE_PREFIX}{key}");
    let mut out = Vec::new();
    for found in properties(document) {
        let named = |key: &str| {
            let name = name(key);
            found
                .iter()
                .filter(move |property| property["name"] == name.as_str())
        };
        for rule in named("ruleId") {
            let id = text(&rule["value"]);
            let owned = |property: &Value| {
                let value = parse(text(&property["value"])).unwrap();
                (value["ruleId"] == id).then_some(value)
            };
            let urls = named("evidenceUrl")
                .filter_map(owned)
                .map(|entry| entry["url"].clone())
                .collect();
            out.push(finding(id, urls, named("replacement").find_map(owned)));
        }
    }
    out
}

fn statements<'a>(format: &str, document: &'a Value) -> Vec<&'a Value> {
    if format == "spdx-2" {
        list(&document["packages"])
            .flat_map(|package| list(&package["annotations"]))
            .filter(|annotation| annotation["annotationType"] == "OTHER")
            .map(|annotation| &annotation["comment"])
            .collect()
    } else {
        list(&document["@graph"])
            .filter(|node| node["type"] == "Annotation")
            .map(|node| &node["statement"])
            .collect()
    }
}

fn read_spdx(format: &str, document: &Value) -> Vec<Value> {
    statements(format, document)
        .into_iter()
        .filter_map(|statement| parse(text(statement)).ok())
        .filter(|value| value["profile"] == PROFILE_PREFIX)
        .map(|value| {
            let urls = list(&value["evidenceUrls"]).cloned().collect();
            let replacement = value.get("replacement").cloned();
            finding(text(&value["ruleId"]), urls, replacement)
        })
        .collect()
}

fn read_predictions(format: &str, document: &Value) -> Vec<Value> {
    if format == "cyclonedx" {
        let name = format!("{PROFILE_PREFIX}prediction");
        properties(document)
            .flatten()
            .filter(|property| property["name"] == name.as_str())
            .filter_map(|property| prediction_from_property(property.get("value")))
            .collect()
    } else {
        statements(format, document)
            .into_iter()
            .filter_map(|statement| prediction_from_statement(Some(statement)))
            .collect()
    }
}

fn sbom() {
    for vector in vectors("sbom") {
        let (format, document) = (text(&vector["format"]), &vector["document"]);
        let found = match text(&vector["operation"]) {
            "read" if format == "cyclonedx" => Value::from(read_cyclonedx(document)),
            "read" => read_spdx(format, document).into(),
            "read-predictions" => read_predictions(format, document).into(),
            _ => {
                use_rules(&vector["rules"]);
                let format = if format == "cyclonedx" {
                    SbomFormat::Cyclonedx
                } else {
                    SbomFormat::Spdx
                };
                let now: DateTime<Utc> = text(&vector["timestamp"]).parse().unwrap();
                let options = EnrichSbomOptions::default();
                let enriched = enrich_sbom(document, Some(format), now, &options).unwrap();
                enriched.document
            }
        };
        assert_eq!(found, vector["expected"], "{}", vector["id"]);
    }
}

fn reject(requirement: &str) -> DeclarationError {
    DeclarationError::Issue(declaration_issue(requirement, "", ""))
}

fn read_standalone(input: &Value) -> Result<Value, DeclarationError> {
    let shape = declaration_structure(input);
    let ending = |suffix: &str| shape.iter().find(|issue| issue.id.ends_with(suffix));
    let mut issue = ending("-03")
        .or_else(|| ending("-06"))
        .or_else(|| ending("-02"))
        .or_else(|| shape.first())
        .cloned();
    if issue.is_none() {
        issue = declaration_semantics(input)?.into_iter().next();
    }
    match issue {
        Some(issue) => Err(DeclarationError::Issue(issue)),
        None => Ok(input.clone()),
    }
}

fn read_manifest(input: &Value) -> Result<Option<Value>, DeclarationError> {
    let manifest = &input["document"];
    let npm = input["format"] == "npm";
    let value = if npm {
        manifest.get("lifecycle")
    } else {
        manifest.get("tool").and_then(|tool| tool.get("lifecycle"))
    };
    let Some(value) = value else { return Ok(None) };
    let name = if npm {
        manifest.get("name")
    } else {
        manifest.get("project").and_then(|p| p.get("name"))
    };
    let component = manifest_component(if npm { "npm" } else { "pypi" }, name)?;
    if npm && let Some(reference) = value.as_str() {
        let path = declaration_reference(reference)?;
        let file = input["files"].get(&path).ok_or_else(|| reject("05"))?;
        let doc = read_standalone(file)?;
        if doc["component"] != component.as_str() {
            return Err(reject("04"));
        }
        return Ok(Some(doc));
    }
    let prefix = if npm { "/lifecycle" } else { "/tool/lifecycle" };
    read_standalone(&expand_declaration(&component, value, prefix)?).map(Some)
}

fn timestamp(value: &str) -> bool {
    DateTime::parse_from_rfc3339(value).is_ok_and(|parsed| {
        parsed
            .with_timezone(&Utc)
            .format("%Y-%m-%dT%H:%M:%SZ")
            .to_string()
            == value
    })
}

fn declaration_answer(input: &Value) -> Result<Value, DeclarationError> {
    let root = input.get("root").map(read_standalone).transpose()?;
    let manifest = if input["format"] == "standalone" {
        Some(read_standalone(&input["document"])?)
    } else {
        read_manifest(input)?
    };
    if let (Some(root), Some(manifest)) = (&root, &manifest)
        && root != manifest
    {
        return Err(reject("05"));
    }
    let Some(doc) = root.or(manifest) else {
        return Ok(json!({ "status": "absent" }));
    };
    if let Some(cle) = doc.get("cle") {
        return Ok(json!({ "status": "valid", "rules": [], "cle": cle }));
    }
    let Some(evidence) = input.get("evidence") else {
        return Ok(json!({ "status": "valid" }));
    };
    let url = https(text(&evidence["url"]));
    let pinned = url.is_some_and(|url| {
        url.path.split('/').any(|part| {
            matches!(part.len(), 40 | 64) && part.bytes().all(|b| b.is_ascii_hexdigit())
        })
    });
    let (observed, reviewed) = (&evidence["observedAt"], &evidence["reviewedAt"]);
    if !pinned
        || !is_iso_date(observed)
        || !is_iso_date(reviewed)
        || text(observed) > text(reviewed)
        || text(&evidence["reviewer"]).trim().is_empty()
    {
        return Err(reject("07"));
    }
    let published = text(&evidence["published"]);
    if !timestamp(published) {
        return Err(reject("08"));
    }
    let component = text(&doc["component"]);
    let (mut rules, mut events): (Vec<Value>, Vec<Value>) = (Vec::new(), Vec::new());
    let mut programs: Vec<&str> = Vec::new();
    let add = |events: &mut Vec<Value>, kind: &str, day: &str, fields: Value| {
        let mut event = json!({
            "id": events.len() + 1, "type": kind,
            "effective": format!("{day}T00:00:00Z"), "published": published,
        });
        event
            .as_object_mut()
            .unwrap()
            .extend(fields.as_object().unwrap().clone());
        events.push(event);
    };
    for line in list(&doc["lines"]) {
        let versions = text(&line["versions"]);
        if let Some(released) = line.get("released") {
            let day = text(&released["date"]);
            if day > text(observed) {
                return Err(reject("03"));
            }
            let fields = json!({ "version": released["version"] });
            add(&mut events, "released", day, fields);
        }
        let programs_of = [
            ("end-of-active-support", Some("active")),
            ("end-of-support", Some("standard")),
            ("end-of-extended-support", Some("extended")),
            ("end-of-life", None),
        ];
        for (key, (declared, program)) in MILESTONE_NAMES.into_iter().zip(programs_of) {
            let Some(value) = line.get(key) else { continue };
            let planned = !value.is_string();
            let deadline = text(if planned { &value["date"] } else { value });
            if let Some(program) = program
                && !programs.contains(&program)
            {
                programs.push(program);
            }
            let mut fields = json!({ "versions": [{ "range": versions }] });
            if let Some(program) = program {
                fields["supportId"] = program.into();
            }
            let kind = if program.is_some() {
                "endOfSupport"
            } else {
                "endOfLife"
            };
            add(&mut events, kind, deadline, fields);
            let future = deadline > text(reviewed);
            if declared == "end-of-support" && future {
                continue;
            }
            let event = if declared == "end-of-life" && future {
                "scheduled-end-of-life"
            } else {
                declared
            };
            let id = sha256_hex(stringify(&json!([component, versions, key]), 0));
            let mut rule = json!({
                "id": format!("declaration.{}", &id[..20]),
                "ecosystem": evidence["ecosystem"], "purl": component, "vers": versions,
                "event": event, "deadline": deadline,
                "title": format!("{component} {event}"),
                "summary": format!("Maintainer declaration gives {deadline} as {event} for {versions}."),
                "severity": "low",
                "confidence": if planned { "likely" } else { "confirmed" },
                "sources": [{ "title": "Maintainer lifecycle declaration", "url": evidence["url"],
                    "accessedAt": observed }],
                "provenance": { "observedAt": observed, "reviewedAt": reviewed,
                    "reviewer": evidence["reviewer"], "method": "upstream" },
            });
            if planned {
                rule["confidenceNote"] = "The maintainer marked this date as planned.".into();
            }
            let disagrees = list(&input["vendorRules"]).any(|vendor| {
                vendor["purl"] == component
                    && vendor["vers"] == versions
                    && (vendor["event"] == event
                        || key == "endOfLife" && vendor["event"] == "end-of-life")
                    && vendor["deadline"] != deadline
            });
            if disagrees {
                return Err(reject("07"));
            }
            rules.push(rule);
        }
    }
    events.reverse();
    let mut cle = json!({
        "$schema": "https://tc54.org/schemas/cle/cle-1.0.0.schema.json",
        "identifier": component, "updatedAt": published, "events": events,
    });
    if !programs.is_empty() {
        let support: Vec<Value> = programs
            .iter()
            .map(|id| {
                let mut out = Map::new();
                out.insert("id".to_owned(), (*id).into());
                out.insert("description".to_owned(), format!("{id} support").into());
                if let Some(policy) = doc.get("policy") {
                    out.insert("url".to_owned(), policy.clone());
                }
                out.into()
            })
            .collect();
        cle["definitions"] = json!({ "support": support });
    }
    Ok(json!({ "status": "valid", "rules": rules, "cle": cle }))
}

fn declaration() {
    for vector in vectors("declaration") {
        let found = match declaration_answer(&vector["declaration"]) {
            Ok(found) => found,
            Err(DeclarationError::Issue(issue)) => {
                json!({ "status": "invalid", "error": issue.id })
            }
            Err(DeclarationError::Other(error)) => panic!("{}: {error}", vector["id"]),
        };
        assert_eq!(found, vector["expected"], "{}", vector["id"]);
    }
}

fn producer() {
    for vector in vectors("producer") {
        let issues = check_producer(&vector["document"], "2026-12-30").unwrap();
        match vector["expected"]["error"].as_str() {
            None => assert!(issues.is_empty(), "{}: {issues:?}", vector["id"]),
            Some(id) => assert!(
                issues
                    .iter()
                    .any(|line| line.starts_with(&format!("{id} "))),
                "{}: {issues:?}",
                vector["id"]
            ),
        }
    }
}

/// The bundled data holds the event each CLE vector names, and the export of one rule agrees.
fn cle() {
    let exported = export_active_cle(None).unwrap();
    for vector in vectors("cle") {
        let document = list(&exported["documents"])
            .find(|document| document["identifier"] == vector["purl"])
            .unwrap();
        let found = list(&document["events"]).any(|event| {
            event["type"] == vector["type"]
                && event["effective"] == vector["effective"]
                && event["versions"][0]["range"] == vector["range"]
                && event["supportId"]
                    .as_str()
                    .is_some_and(|id| id.starts_with(text(&vector["supportId"])))
        });
        assert!(found, "{}", vector["ruleId"]);
    }
    assert_eq!(
        export_cle(&[]).unwrap(),
        json!({ "documents": [], "skipped": 0 })
    );
}

fn extension_fields() {
    for vector in vectors("extension-fields") {
        use_rules(&vector["rules"]);
        let query = &vector["query"];
        let options = CheckOptions::on(query["asOf"].as_str());
        let result = check(text(&query["purl"]), query["version"].as_str(), &options).unwrap();
        let ids: Vec<&Value> = list(&result["matches"]).map(|m| &m["ruleId"]).collect();
        let first = result["matches"].get(0);
        let rule = first
            .and_then(|found| list(&vector["rules"]).find(|rule| rule["id"] == found["ruleId"]));
        let found = json!({
            "status": if first.is_some() { "affected" } else { "no-match" },
            "event": rule.map(|rule| &rule["event"]),
            "deadline": first.map(|found| &found["date"]),
            "matchedRuleIds": ids,
        });
        assert_eq!(found, vector["expected"], "{}", vector["id"]);
    }
}

/// One test: the data loader is process-wide.
#[test]
fn e5_vectors() {
    configure_active_data(DataSourceOptions {
        pinned_version: Some("bundled".to_owned()),
        ..DataSourceOptions::default()
    });
    cle();
    producer();
    declaration();
    sbom();
    extension_fields();
}
