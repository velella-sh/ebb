//! Every E10d recording replays to the draft bytes of `tests/importers/replay.test.ts`, and
//! every call `rust/record-e10d.mjs` recorded from the TypeScript tests answers the same.

use ebb_tools::Error;
use ebb_tools::importers::e10d::{
    containers, github, helm, kubernetes, managed, runtimes, servers, terraform,
};
use ebb_tools::importers::run::run_importer;
use ebb_tools::importers::{self, Importer};
use ebb_tools::importers::{Context, FetchOptions, Output};
use ebb_tools::recording::{self, Replay};
use indexmap::IndexMap;
use serde_json::{Value, json};
use std::io::Read;
use std::path::{Path, PathBuf};

const IDS: [&str; 34] = [
    "actions-archived",
    "ci-images-1",
    "cle",
    "container-official-images",
    "container-tags",
    "database-1",
    "database-2",
    "github-actions-runtime",
    "helm-deprecated",
    "image-variants",
    "jvm-vendors",
    "kubernetes-1",
    "kubernetes-2",
    "kubernetes-gates",
    "managed-aws-database",
    "managed-aws-kubernetes",
    "managed-azure-database",
    "managed-azure-kubernetes",
    "managed-google-database",
    "managed-google-kubernetes",
    "managed-heroku-database",
    "rubygems-archived",
    "runner-images",
    "server-software-container",
    "server-software-database",
    "server-software-infrastructure",
    "server-software-java",
    "serverless-1",
    "serverless-2",
    "shell-1",
    "swiftpm-archived",
    "terraform-1",
    "terraform-2",
    "terraform-3",
];

fn json_file(path: &str) -> Value {
    serde_json::from_str(&std::fs::read_to_string(path).expect(path)).expect(path)
}

/// The checked-in vendor captures as one recording, the first capture of each URL.
fn vendor_recording() -> Value {
    let mut responses: IndexMap<String, Value> = IndexMap::new();
    for capture in json_file("tools/rule-checks/evidence.json")["captures"]
        .as_array()
        .expect("captures")
    {
        let url = capture["url"].as_str().expect("url");
        if responses.contains_key(url) {
            continue;
        }
        let body = capture["body"].as_str().map_or_else(
            || {
                let digest = capture["sha256"].as_str().expect("sha256");
                let path = format!("tools/rule-checks/captures/{digest}.gz");
                let mut body = String::new();
                flate2::read::GzDecoder::new(std::fs::File::open(&path).expect("capture"))
                    .read_to_string(&mut body)
                    .expect("gzip");
                body
            },
            str::to_owned,
        );
        responses.insert(
            url.to_owned(),
            json!({ "url": url, "body": body, "sha256": capture["sha256"] }),
        );
    }
    json!({
        "schemaVersion": "ebb.importer-recording.v1",
        "importer": "",
        "recordedAt": "2026-12-20",
        "responses": responses.into_values().collect::<Vec<_>>(),
    })
}

/// The importers `tests/importers/replay-fixtures.ts` builds with its own selection.
fn fixture(id: &str) -> Option<Box<dyn Importer>> {
    Some(match id {
        "actions-archived" => Box::new(github::ArchivedActions::of(&[
            "actions-rs/toolchain",
            "actions/checkout",
            "actions/upload-release-asset",
        ])),
        "rubygems-archived" => Box::new(github::RepositoryArchived::of(
            "gem",
            &["htmlentities", "rake"],
        )),
        "swiftpm-archived" => Box::new(github::RepositoryArchived::of(
            "swift",
            &[
                "github.com/apple/swift-numerics",
                "github.com/peripheryapp/periphery",
            ],
        )),
        "runner-images" => Box::new(github::RunnerImages::reviewed(Vec::new())),
        "kubernetes-gates" => Box::new(kubernetes::Gates {
            snapshot: Some(json_file(
                "tests/importers/recordings/k8s-helm-removals/kubernetes-gates.json",
            )),
        }),
        "helm-deprecated" => {
            let grafana = "https://grafana.github.io/helm-charts";
            let selection = json!({
                "checkedAt": "2026-12-07",
                "repositories": { "grafana": grafana },
                "charts": [
                    ["grafana", "loki-stack", 1],
                    ["grafana", "promtail", 1],
                    ["grafana", "k8s-monitoring", 1],
                ],
            });
            let publishers = IndexMap::from([("grafana".to_owned(), grafana.to_owned())]);
            Box::new(helm::HelmDeprecated::collect(selection, publishers))
        }
        "terraform-3" => Box::new(terraform::Schema {
            snapshots: ["aws-5.100.0", "aws-6.0.0"]
                .map(|name| {
                    json_file(&format!(
                        "tests/fixtures/terraform-schema/{name}.extract.json"
                    ))
                })
                .to_vec(),
        }),
        _ => return None,
    })
}

fn recording_path(id: &str) -> PathBuf {
    let folder = "tests/importers/recordings";
    if id == "cle" {
        return "tests/fixtures/cle/apache-maven.recording.json".into();
    }
    if [
        "container-tags",
        "image-variants",
        "helm-deprecated",
        "kubernetes-gates",
        "terraform-3",
    ]
    .contains(&id)
    {
        return format!("{folder}/kit/{id}.json").into();
    }
    if let Some(rest) = id.strip_prefix("managed-") {
        let vendor = rest.split('-').next().unwrap_or(rest);
        return format!("{folder}/managed-{vendor}.json").into();
    }
    format!("{folder}/{id}.json").into()
}

fn replay(importer: &dyn Importer, vendor: &Value) -> ebb_tools::Result<String> {
    let id = importer.id();
    let recorded = if id == "jvm-vendors" || id.starts_with("server-software-") {
        let mut recorded = vendor.clone();
        recorded["importer"] = id.into();
        // Not `validate`: its secret scan over every capture takes minutes in a debug build.
        serde_json::from_value(recorded)?
    } else {
        recording::read(&recording_path(id))?
    };
    let drafts = run_importer(importer, &Replay::new(recorded, None)?)?;
    ebb_tools::output::json_text(&drafts)
}

#[test]
fn recordings_replay_to_the_typescript_bytes() {
    // The importers read their selections relative to the repository root.
    std::env::set_current_dir(Path::new(env!("CARGO_MANIFEST_DIR")).join("../.."))
        .expect("repository root");
    let expected = json_file("tests/importers/recordings/kit/expected-sha256.json");
    let registered = importers::all();
    let vendor = vendor_recording();
    let mut failures = Vec::new();
    for id in IDS {
        let custom = fixture(id);
        let Some(importer) = custom
            .as_deref()
            .or_else(|| registered.iter().find(|i| i.id() == id).map(|i| &**i))
        else {
            failures.push(format!("{id}: not registered"));
            continue;
        };
        let started = std::time::Instant::now();
        let replayed = replay(importer, &vendor);
        eprintln!("replayed {id} in {:?}", started.elapsed());
        match replayed {
            Ok(text) if expected[id] == recording::sha256(text.as_bytes()) => {}
            Ok(text) => {
                let out = std::env::temp_dir().join(format!("ebb-e10d-{id}.json"));
                std::fs::write(&out, text).expect("write drafts");
                failures.push(format!("{id}: different bytes, see {}", out.display()));
            }
            Err(error) => failures.push(format!("{id}: {}", error.0)),
        }
    }
    assert!(failures.is_empty(), "{}", failures.join("\n"));
}

/// The responses one TypeScript test gave its importer.
struct Recorded {
    now: chrono::DateTime<chrono::Utc>,
    responses: Vec<Value>,
}

impl Context for Recorded {
    fn now(&self) -> chrono::DateTime<chrono::Utc> {
        self.now
    }
    fn fetch_text(&self, url: &str, options: &FetchOptions) -> ebb_tools::Result<String> {
        let body = options.body.as_deref();
        let found = self
            .responses
            .iter()
            .find(|r| r["url"] == url && r["body"].as_str() == body)
            .ok_or_else(|| Error(format!("No response was recorded for {url}")))?;
        match found["error"].as_str() {
            Some(error) => Err(Error::new(error)),
            None => Ok(found["text"].as_str().unwrap_or_default().to_owned()),
        }
    }
}

fn strings(value: &Value) -> Vec<String> {
    serde_json::from_value(value.clone()).unwrap_or_default()
}

fn text(value: &Value) -> &str {
    value.as_str().unwrap_or_default()
}

fn values(value: &Value) -> &[Value] {
    value.as_array().map_or(&[], Vec::as_slice)
}

fn typed<T: serde::de::DeserializeOwned>(value: &Value) -> ebb_tools::Result<T> {
    Ok(serde_json::from_value(value.clone())?)
}

/// `[id, factory arguments, now, responses]` of one recorded importer run.
fn import(a: &[Value], registered: &[Box<dyn Importer>]) -> ebb_tools::Result<Value> {
    let id = text(&a[0]);
    let given = values(&a[1]);
    let first = given.first();
    let custom: Option<Box<dyn Importer>> = match id {
        "actions-archived" => first.map(|names| {
            let names = strings(names);
            let names: Vec<&str> = names.iter().map(String::as_str).collect();
            Box::new(github::ArchivedActions::of(&names)) as Box<dyn Importer>
        }),
        "github-actions-runtime" => first.map(|names| {
            let additional = strings(names);
            Box::new(github::ActionsRuntime { additional }) as Box<dyn Importer>
        }),
        "rubygems-archived" | "swiftpm-archived" => {
            let names = strings(&given[1]);
            let names: Vec<&str> = names.iter().map(String::as_str).collect();
            Some(Box::new(github::RepositoryArchived::of(
                if id == "rubygems-archived" {
                    "gem"
                } else {
                    "swift"
                },
                &names,
            )))
        }
        "runner-images" => first.map(|reviewed| {
            let reviewed = values(reviewed).to_vec();
            Box::new(github::RunnerImages::reviewed(reviewed)) as Box<dyn Importer>
        }),
        "helm-deprecated" => first.map(|evidence| {
            Box::new(helm::HelmDeprecated::evidence(evidence.clone())) as Box<dyn Importer>
        }),
        "kubernetes-gates" => first.map(|snapshot| {
            let snapshot = Some(snapshot.clone());
            Box::new(kubernetes::Gates { snapshot }) as Box<dyn Importer>
        }),
        "terraform-3" => first.map(|snapshots| {
            let snapshots = values(snapshots).to_vec();
            Box::new(terraform::Schema { snapshots }) as Box<dyn Importer>
        }),
        _ => None,
    };
    let importer = custom
        .as_deref()
        .or_else(|| registered.iter().find(|i| i.id() == id).map(|i| &**i))
        .ok_or_else(|| Error(format!("{id} is not registered")))?;
    let context = Recorded {
        now: chrono::DateTime::parse_from_rfc3339(text(&a[2]))
            .map_err(|error| Error(error.to_string()))?
            .to_utc(),
        responses: values(&a[3]).to_vec(),
    };
    Ok(match importer.import(&context)? {
        Output::Table { table, notes } => json!({ "table": table, "notes": notes }),
        Output::Drafts(drafted) => {
            let mut out = json!({ "rules": drafted.rules, "notes": drafted.notes });
            if let Some(rows) = drafted.source_rows {
                out["sourceRows"] = rows.into();
            }
            if let Some(purls) = drafted.observed_purls {
                out["observedPurls"] = purls.into();
            }
            out
        }
    })
}

fn call(function: &str, a: &[Value]) -> ebb_tools::Result<Value> {
    let arg = |index: usize| a.get(index).unwrap_or(&Value::Null);
    let first = text(arg(0));
    Ok(match function {
        "actions-archived.declaredSuccessor" => json!(github::declared_successor(first)),
        "container.officialTags" => {
            json!(
                containers::official_tags(first)
                    .into_iter()
                    .collect::<Vec<_>>()
            )
        }
        "container-tags.libraryBlob" => json!(containers::library_blob(first)),
        "container-tags.observedTags" => json!(containers::observed_tags(first, text(arg(1)))?),
        "container-tags.validateImageSelection" => {
            containers::validate_image_selection(arg(0))?;
            Value::Null
        }
        "container-tags.draftEndedImageLines" => {
            let (rules, notes) =
                containers::draft_ended_image_lines(arg(0), values(arg(1)), values(arg(2)))?;
            json!({ "rules": rules, "notes": notes })
        }
        "database-1.toIsoDate" => json!(runtimes::postgresql_date(first)),
        "database-1.parseVersioningTable" => json!(runtimes::parse_versioning_table(first)),
        "helm-deprecated.helmIndexUrl" => json!(helm::helm_index_url(first)),
        "helm-deprecated.helmChartPurl" => json!(helm::helm_chart_purl(first, text(arg(1)))),
        "helm-deprecated.readHelmIndex" => json!(helm::read_helm_index(
            first,
            &strings(arg(1)),
            text(arg(2))
        )?),
        "image-variants.parseFields" => {
            let blocks: Vec<Vec<(String, String)>> = containers::parse_fields(first)?
                .into_iter()
                .map(|block| block.into_iter().collect())
                .collect();
            json!(blocks)
        }
        "image-variants.fieldList" => {
            let pattern =
                fancy_regex::Regex::new(text(arg(1))).map_err(|error| Error(error.to_string()))?;
            json!(containers::field_list(arg(0).as_str(), &pattern)?)
        }
        "kubernetes-1.parseKubernetesDeprecationGuide" => {
            let (rules, notes) = kubernetes::parse_deprecation_guide(first);
            json!({ "rules": rules, "notes": notes })
        }
        "kubernetes-gates.readGate" => json!(kubernetes::read_gate(first, text(arg(1)))?),
        "kubernetes-gates.gateRemovals" => json!(kubernetes::gate_removals(arg(0))),
        "managed-calendars.exactScheduleDay" => json!(managed::exact_schedule_day(first)),
        "managed-calendars.monthEnd" => json!(managed::month_end(first)),
        "managed-calendars.replayManagedCalendar" => {
            let calendar: managed::Calendar = typed(arg(0))?;
            let sources: Vec<(String, String)> = typed(arg(1))?;
            let result =
                managed::replay_managed_calendar(&calendar, &sources.into_iter().collect())?;
            // The TypeScript hands the calendar through untouched.
            json!({ "calendar": arg(0), "rows": result.rows })
        }
        "repository-archived.gemRepository" => {
            json!(github::gem_repository(first, arg(1)).map(
                |(repository, pointer)| json!({ "repository": repository, "pointer": pointer })
            ))
        }
        "repository-archived.swiftRepository" => json!(github::swift_repository(first)),
        "runner-images.parseLongDate" => json!(github::parse_long_date(first)),
        "runner-images.parseImageTable" => json!(github::parse_image_table(first)),
        "runner-images.runnerRetirementDate" => json!(github::runner_retirement_date(first)),
        "server-software.serverImageSource" => servers::server_image_source(first, text(arg(1))),
        "serverless-1.sectionAfterHeading" => {
            json!(runtimes::section_after_heading(first, text(arg(1))))
        }
        "serverless-1.runtimeFamily" => json!(runtimes::lambda_family(first)),
        "serverless-1.parseRuntimeTable" => json!(runtimes::parse_runtime_table(first)),
        "serverless-1.pickReplacement" => {
            let rows: Vec<runtimes::RuntimeRow> = typed(arg(1))?;
            json!(runtimes::lambda_replacement(first, &rows))
        }
        "serverless-2.runtimeFamily" => json!(runtimes::cloud_functions_family(first)),
        "serverless-2.parseGCloudRuntimePage" => {
            json!(runtimes::parse_cloud_runtime_page(first))
        }
        "serverless-2.pickReplacement" => {
            let rows: Vec<runtimes::CloudRuntimeRow> = typed(arg(1))?;
            json!(runtimes::cloud_replacement(first, &rows, text(arg(2))))
        }
        "shell-1.toIsoDate" => json!(runtimes::powershell_date(first)),
        "shell-1.parseSupportTables" => json!(runtimes::parse_support_tables(first)),
        "terraform-2.datedStatements" => json!(terraform::dated_statements(first)),
        "terraform-2.guideReplacements" => json!(terraform::guide_replacements(
            first,
            text(arg(1)),
            text(arg(2))
        )),
        "terraform-3.terraformBlockPurl" => json!(terraform::block_purl(
            first,
            text(arg(1)),
            text(arg(2)),
            arg(3).as_str()
        )),
        "terraform-schema.trimSchema" => {
            terraform::trim_schema(arg(0), text(arg(1)), text(arg(2)), text(arg(3)))?
        }
        "terraform-schema-diff.schemaFindings" => {
            json!(terraform::schema_findings(values(arg(0)))?)
        }
        _ => return Err(Error(format!("{function} has no Rust counterpart"))),
    })
}

/// A property that is `undefined` in TypeScript is absent from the fixture.
fn without_nulls(value: Value) -> Value {
    match value {
        Value::Object(map) => map
            .into_iter()
            .filter(|(_, value)| !value.is_null())
            .map(|(key, value)| (key, without_nulls(value)))
            .collect(),
        Value::Array(items) => items.into_iter().map(without_nulls).collect(),
        other => other,
    }
}

#[test]
fn recorded_typescript_calls_answer_the_same() {
    let recorded: Vec<Value> =
        serde_json::from_str(include_str!("fixtures/e10d.json")).expect("fixtures/e10d.json");
    std::env::set_current_dir(Path::new(env!("CARGO_MANIFEST_DIR")).join("../.."))
        .expect("repository root");
    let registered = importers::all();
    let mut failures = Vec::new();
    for entry in &recorded {
        let function = text(&entry["f"]);
        let a = values(&entry["a"]);
        let (name, answer) = if function == "import" {
            (format!("import {}", text(&a[0])), import(a, &registered))
        } else {
            (function.to_owned(), call(function, a))
        };
        let matches = match (&answer, entry["e"].as_str()) {
            (Ok(answer), None) => {
                without_nulls(answer.clone()) == without_nulls(entry["r"].clone())
            }
            (Err(error), Some(expected)) => error.0 == expected,
            _ => false,
        };
        if !matches {
            let got = match answer {
                Ok(answer) => answer.to_string(),
                Err(error) => format!("error: {}", error.0),
            };
            let wanted = entry.get("e").unwrap_or(&entry["r"]).to_string();
            failures.push(format!(
                "{name}\n  want {}\n  got  {}",
                wanted.chars().take(600).collect::<String>(),
                got.chars().take(600).collect::<String>()
            ));
        }
    }
    assert!(
        failures.is_empty(),
        "{} of {}:\n{}",
        failures.len(),
        recorded.len(),
        failures.join("\n")
    );
}
