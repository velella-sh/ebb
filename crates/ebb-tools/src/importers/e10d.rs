//! Importers of package E10d: containers, Kubernetes, clouds and databases. See `records/rust-migration/ebb.md`.
//!
//! Each submodule ports the TypeScript files its doc comment names, under `tools/importers/`.

pub mod cle;
pub mod containers;
pub mod github;
pub mod helm;
mod helm_publishers;
pub mod kubernetes;
pub mod managed;
pub mod runtimes;
pub mod servers;
pub mod terraform;

use super::{Drafted, Importer, Output, readable::readable_when_empty};
use crate::{Error, Result};
use chrono::{DateTime, Datelike, Days, NaiveDate, Utc};
use serde_json::{Map, Value};
use std::path::{Path, PathBuf};

pub(super) fn importers() -> Vec<Box<dyn Importer>> {
    let root = PathBuf::from(".");
    let mut list = managed::importers(&root);
    list.extend(servers::server_importers());
    list.push(Box::new(github::CiImages));
    list.push(Box::new(cle::Cle::new(&root)));
    list.push(Box::new(containers::OfficialImages));
    // Only the count of selected images is needed up front; a missing file fails the run itself.
    let images = read_json(&root.join(containers::POLICY_PATH))
        .ok()
        .and_then(|selection| selection["images"].as_array().map(Vec::len));
    list.push(readable_when_empty(
        Box::new(containers::ContainerTags::new(&root)),
        images.unwrap_or(0) as u64,
    ));
    list.push(Box::new(runtimes::PostgresqlVersioning));
    list.push(Box::new(runtimes::DatabaseVendors));
    list.push(Box::new(github::ActionsRuntime::default()));
    list.push(Box::new(containers::ImageVariants::new(&root)));
    list.push(Box::new(servers::JvmVendors));
    list.push(Box::new(kubernetes::DeprecationGuide));
    list.push(Box::new(kubernetes::Releases));
    list.push(Box::new(kubernetes::Gates { snapshot: None }));
    list.push(Box::new(helm::HelmDeprecated::selected(&root)));
    list.push(Box::new(github::ArchivedActions::selected(&root)));
    list.push(Box::new(github::RepositoryArchived::selected("gem", &root)));
    let swift = github::RepositoryArchived::selected("swift", &root);
    let swift_count = swift.count();
    list.push(readable_when_empty(Box::new(swift), swift_count));
    list.push(Box::new(github::RunnerImages::default()));
    list.push(Box::new(runtimes::LambdaRuntimes));
    list.push(Box::new(runtimes::CloudFunctionsRuntimes));
    list.push(Box::new(runtimes::PowershellLifecycle));
    list.push(Box::new(terraform::Cli));
    list.push(Box::new(terraform::ProviderGuides));
    list.push(Box::new(terraform::Schema { snapshots: vec![] }));
    list
}

/// The maintainer scripts these files carry: `ebb-tools e10d <script> [arguments]`.
/// The importer the `--terraform-snapshots` or `--gate-website` input selects.
pub(super) fn selected(
    id: &str,
    terraform_snapshots: Option<&Path>,
    gate_website: Option<&Path>,
    recording: bool,
) -> Result<Option<Box<dyn Importer>>> {
    let mut selected: Option<Box<dyn Importer>> = None;
    if let Some(directory) = terraform_snapshots {
        if id != "terraform-3" {
            return Err(Error::new(
                "--terraform-snapshots is only supported by terraform-3.",
            ));
        }
        let snapshots = terraform::read_provider_snapshots(directory)?;
        selected = Some(Box::new(terraform::Schema { snapshots }));
    }
    if let Some(website) = gate_website {
        if id != "kubernetes-gates" {
            return Err(Error::new(
                "--gate-website is only supported by kubernetes-gates.",
            ));
        }
        if recording {
            return Err(Error::new(
                "Use the Kubernetes gate recorder to capture or replay a website checkout.",
            ));
        }
        let snapshot = kubernetes::read_website(website)?;
        selected = Some(Box::new(kubernetes::Gates {
            snapshot: Some(snapshot),
        }));
    }
    Ok(selected)
}

pub fn main(arguments: &[String]) -> Result<u8> {
    let usage = || {
        Error::new(
            "Usage: ebb-tools e10d actions-top|repository-archived|kubernetes-gates|helm-evidence|terraform-schema|container-tags-capture [arguments]",
        )
    };
    let (script, rest) = arguments.split_first().ok_or_else(usage)?;
    match script.as_str() {
        "actions-top" => github::actions_top_main(rest),
        "repository-archived" => github::repository_archived_main(),
        "kubernetes-gates" => kubernetes::gates_main(rest),
        "helm-evidence" => helm::evidence_main(rest),
        "terraform-schema" => terraform::schema_main(rest),
        "container-tags-capture" => containers::capture_main(rest),
        _ => Err(usage()),
    }
    .map(|()| 0)
}

pub(crate) fn read_text(path: &Path) -> Result<String> {
    std::fs::read_to_string(path).map_err(|error| Error(format!("{}: {error}", path.display())))
}

pub(crate) fn read_json(path: &Path) -> Result<Value> {
    Ok(serde_json::from_str(&read_text(path)?)?)
}

/// The string at `key`, empty when there is none.
fn text<'a>(value: &'a Value, key: &str) -> &'a str {
    value[key].as_str().unwrap_or_default()
}

fn list<'a>(value: &'a Value, key: &str) -> &'a [Value] {
    value[key].as_array().map_or(&[], Vec::as_slice)
}

fn object(value: Value) -> Map<String, Value> {
    match value {
        Value::Object(map) => map,
        _ => Map::new(),
    }
}

/// Sets `key` when there is a value: an `undefined` property of the TypeScript is absent here.
fn put(rule: &mut Value, key: &str, value: Option<impl Into<Value>>) {
    if let Some(value) = value {
        rule[key] = value.into();
    }
}

fn drafted(rules: Vec<Value>, notes: Vec<String>) -> Output {
    Output::Drafts(Box::new(Drafted {
        rules: rules.into_iter().map(object).collect(),
        notes,
        ..Drafted::default()
    }))
}

fn is_iso(value: &str) -> bool {
    velella_ebb::registry::is_iso_date(&Value::String(value.to_owned()))
}

fn iso(day: Option<NaiveDate>) -> String {
    day.map(|day| day.format("%Y-%m-%d").to_string())
        .unwrap_or_default()
}

/// `Date.UTC(year, month0, day)`: months and days past the end roll over.
fn utc_day(year: i64, month0: i64, day: i64) -> Option<NaiveDate> {
    let year = i32::try_from(year + month0.div_euclid(12)).ok()?;
    let first = NaiveDate::from_ymd_opt(year, month0.rem_euclid(12) as u32 + 1, 1)?;
    let offset = Days::new((day - 1).unsigned_abs());
    if day >= 1 {
        first.checked_add_days(offset)
    } else {
        first.checked_sub_days(offset)
    }
}

/// The same day a year after the run.
fn year_after(now: DateTime<Utc>) -> String {
    let day = now.date_naive();
    iso(utc_day(
        i64::from(day.year()) + 1,
        i64::from(day.month0()),
        i64::from(day.day()),
    ))
}

fn add_days(day: &str, days: u64) -> String {
    iso(day
        .parse::<NaiveDate>()
        .ok()
        .and_then(|day| day.checked_add_days(Days::new(days))))
}

fn utf16_len(value: &str) -> usize {
    value.encode_utf16().count()
}

/// `encodeURIComponent`.
fn encode_component(value: &str) -> String {
    let mut out = String::new();
    for byte in value.bytes() {
        if byte.is_ascii_alphanumeric() || b"-_.!~*'()".contains(&byte) {
            out.push(char::from(byte));
        } else {
            out += &format!("%{byte:02X}");
        }
    }
    out
}

/// One YAML document as JSON values, with the YAML 1.2 core types the TypeScript `yaml` package reads.
fn yaml(source: &str) -> Result<Value> {
    use yaml_rust2::{Yaml, YamlLoader};
    fn convert(node: &Yaml) -> Value {
        match node {
            Yaml::String(text) => Value::String(text.clone()),
            Yaml::Integer(number) => Value::from(*number),
            Yaml::Real(text) => text
                .parse::<f64>()
                .ok()
                .and_then(serde_json::Number::from_f64)
                .map_or(Value::Null, Value::Number),
            Yaml::Boolean(flag) => Value::Bool(*flag),
            Yaml::Array(items) => Value::Array(items.iter().map(convert).collect()),
            Yaml::Hash(entries) => Value::Object(
                entries
                    .iter()
                    .map(|(key, value)| {
                        let key = match convert(key) {
                            Value::String(key) => key,
                            other => other.to_string(),
                        };
                        (key, convert(value))
                    })
                    .collect(),
            ),
            _ => Value::Null,
        }
    }
    let documents = YamlLoader::load_from_str(source).map_err(|error| Error(error.to_string()))?;
    if documents.len() > 1 {
        return Err(Error::new("Source contains multiple documents."));
    }
    Ok(documents.first().map_or(Value::Null, convert))
}
