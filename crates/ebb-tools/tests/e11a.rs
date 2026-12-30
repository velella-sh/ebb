//! Replays what the TypeScript modules answered in their own tests (`node rust/record-e11a.mjs`).

use chrono::{DateTime, Utc};
use ebb_tools::build::registry_shards;
use ebb_tools::coverage::runtimes;
use ebb_tools::docs::markdown;
use ebb_tools::importers::{diff, html, registry_text, vendor_lines};
use ebb_tools::release::{data_changelog, prepare};
use ebb_tools::rule_checks::gates;
use ebb_tools::rules::{lifecycle_declaration, rule_cases};
use ebb_tools::safety::{anomaly, budget};
use ebb_tools::sources::{archive_reference, check_sources, source_date, source_independence};
use ebb_tools::vendor_drift::{content, extract, locator};
use ebb_tools::{Result, metrics};
use serde::Serialize;
use serde::de::DeserializeOwned;
use serde_json::{Value, json};
use velella_ebb::types::registry::RegistryRule;
use velella_ebb::validate::js::url;

/// Calls where the Rust port answers differently on purpose, by a piece of their arguments.
const SKIPPED: &[(&str, &str)] = &[
    // An empty feed is stamped with the current time.
    ("release/data-changelog.generateAtomFeed", "[[]]"),
];

fn s(value: &Value) -> &str {
    value.as_str().unwrap_or_default()
}

fn opt(value: &Value) -> Option<&str> {
    value.as_str()
}

fn n(value: &Value) -> usize {
    value.as_u64().unwrap_or(0) as usize
}

fn typed<T: DeserializeOwned>(value: &Value) -> T {
    serde_json::from_value(value.clone()).unwrap_or_else(|e| panic!("{e}: {value}"))
}

fn out(value: impl Serialize) -> Result<Value> {
    Ok(serde_json::to_value(value)?)
}

fn array(value: &Value) -> Vec<Value> {
    value.as_array().cloned().unwrap_or_default()
}

fn date(value: &Value) -> DateTime<Utc> {
    s(&value["$date"]).parse().expect("a date")
}

fn set(value: &[String]) -> Value {
    json!({ "$set": value })
}

fn call(name: &str, a: &[Value]) -> Result<Value> {
    let arg = |i: usize| a.get(i).unwrap_or(&Value::Null);
    let (x, y, z) = (arg(0), arg(1), arg(2));
    match name {
        "metrics/header.metric" => out(metrics::metric(x.clone())),
        "metrics/header.metricItems" => out(metrics::metric_items(s(x))?),
        "sources/archive-reference.captureDay" => out(archive_reference::capture_day(s(x))),
        "sources/archive-reference.replayTimestamp" => {
            out(archive_reference::replay_timestamp(s(x)))
        }
        "sources/archive-reference.validCaptureTimestamp" => {
            out(archive_reference::valid_capture_timestamp(s(x)))
        }
        "sources/archive-reference.matchesCaptureSource" => {
            let parse = |v: &Value| url(s(&v["$url"])).expect("a URL");
            out(archive_reference::matches_capture_source(
                &parse(x),
                &parse(y),
            ))
        }
        "sources/archive-reference.hasArchiveReference" => {
            out(archive_reference::has_archive_reference(x, y))
        }
        "sources/source-date.containsDate" => out(source_date::contains_date(s(x), s(y))),
        "sources/source-date.evidenceDates" => out(source_date::evidence_dates(s(x))),
        "sources/source-independence.officialDocument" => {
            out(source_independence::official_document(x))
        }
        "sources/source-independence.evidenceCoverage" => {
            let (independent, aggregator) = source_independence::evidence_coverage(x);
            Ok(json!({ "independent": independent, "citesAggregator": aggregator }))
        }
        "sources/source-independence.singleSourceReason" => {
            out(source_independence::single_source_reason(x))
        }
        "sources/source-independence.renderSourceCoverage" => out(
            source_independence::render_source_coverage(x, Some(y).filter(|v| !v.is_null())),
        ),
        "sources/check-sources.checkSources" => {
            let registries: Vec<check_sources::NamedRegistry> = typed(x);
            let seen = arg(3).clone();
            let observe =
                move |address: &str| -> check_sources::SourceObservation { typed(&seen[address]) };
            let (report, _) =
                check_sources::check_sources(&registries, y, date(z), &observe, None)?;
            Ok(report)
        }
        "sources/check-sources.isBotChallenge" => out(check_sources::is_bot_challenge(&typed(x))),
        "sources/check-sources.evaluateJsonPointer" => {
            out(check_sources::evaluate_json_pointer(x, s(y))?)
        }
        "sources/check-sources.extractRuleVersionTokens" => {
            out(check_sources::extract_rule_version_tokens(x))
        }
        "sources/check-sources.updatedLock" => {
            let observations = array(&y["$map"])
                .iter()
                .map(|pair| (s(&pair[0]).to_owned(), typed(&pair[1])))
                .collect();
            out(check_sources::updated_lock(
                x,
                &observations,
                date(z),
                a.get(3).filter(|v| !v.is_null()),
            ))
        }
        "sources/check-sources.failingCategories" => out(check_sources::failing_categories(
            x,
            &typed::<Vec<String>>(y),
        )),
        "sources/check-sources.renderSummary" => out(check_sources::render_summary(x)),
        "sources/check-sources.normalizeGitHubBlobUrl" => {
            out(check_sources::normalize_git_hub_blob_url(s(x)))
        }
        "sources/check-sources.formatDeadSourceMarker" => {
            out(check_sources::format_dead_source_marker(s(x)))
        }
        "sources/check-sources.extractDeadSourceHash" => {
            out(check_sources::extract_dead_source_hash(s(x)))
        }
        "sources/check-sources.renderDeadSourceIssue" => {
            out(check_sources::render_dead_source_issue(x))
        }
        "vendor-drift/content.pageText" => out(content::page_text(s(x))),
        "vendor-drift/content.contentFingerprint" => out(content::content_fingerprint(s(x))),
        "vendor-drift/extract.tableLabels" => out(extract::table_labels(s(x), s(y), s(z))),
        "vendor-drift/extract.locate" => out(extract::locate(s(x), &typed(y), opt(z))?),
        "vendor-drift/extract.extract" => out(extract::extract(s(x), &typed(y), opt(z))?),
        "vendor-drift/locator.dateLocators" => out(locator::date_locators(&typed(x))),
        "vendor-drift/locator.validateLocators" => {
            locator::validate_locators(&typed(x), &array(y))?;
            Ok(Value::Null)
        }
        "vendor-drift/locator.datedCoverage" => out(locator::dated_coverage(&typed(x), &array(y))),
        "build/registry-shards.assemble" => {
            let parts = array(&y["$map"])
                .iter()
                .map(|pair| (s(&pair[0]).to_owned(), s(&pair[1]).to_owned()))
                .collect();
            out(registry_shards::assemble(s(x), &parts)?)
        }
        "rules/lifecycle-declaration.declarationRule" => out(
            lifecycle_declaration::declaration_rule(s(x), s(y), s(z), arg(3), arg(4)),
        ),
        "rules/lifecycle-declaration.declarationAnswer" => {
            out(lifecycle_declaration::declaration_answer(x)?)
        }
        "rules/rule-cases.matchingRules" => {
            let rules = array(x);
            let rules: Vec<&Value> = rules.iter().collect();
            out(rule_cases::matching_rules(
                &rules,
                s(y),
                s(z),
                opt(arg(3)),
                opt(arg(4)),
            )?)
        }
        "rules/rule-cases.renderCaseFailure" => out(rule_cases::render_case_failure(
            &rule_cases::RuleCaseFailure {
                file: s(&x["file"]).to_owned(),
                case: typed(&x["case"]),
                actual: typed(&x["actual"]),
            },
        )),
        "docs/markdown.escapeTableCell" => out(markdown::escape_table_cell(s(x))),
        "docs/markdown.slugifyHeading" => out(markdown::slugify_heading(s(x))),
        "docs/markdown.categorizeUrl" => out(markdown::categorize_url(s(x))),
        "docs/markdown.extractHeadings" => {
            let mut found: Vec<String> = markdown::extract_headings(s(x)).into_iter().collect();
            found.sort();
            Ok(set(&found))
        }
        "docs/markdown.extractMarkdownLinks" => out(markdown::extract_markdown_links(s(x), s(y))),
        "release/data-changelog.ruleLink" => out(data_changelog::rule_link(s(x), opt(y))),
        "release/data-changelog.linkRuleIdsInMarkdown" => {
            out(data_changelog::link_rule_ids_in_markdown(s(x), opt(y)))
        }
        "release/data-changelog.formatChangelogSection" => {
            let number = y["pullRequest"].as_u64().map(|n| n.to_string());
            out(data_changelog::format_changelog_section(
                x,
                &data_changelog::ChangelogFormatOptions {
                    version: s(&y["version"]),
                    date: opt(&y["date"]),
                    pull_request: opt(&y["pullRequest"]).or(number.as_deref()),
                    contributor: opt(&y["contributor"]),
                    base_url: opt(&y["baseUrl"]),
                },
            ))
        }
        "release/data-changelog.generateAtomFeed" => {
            let releases: Vec<data_changelog::ChangelogRelease> = typed(x);
            let options = if y.is_null() {
                Default::default()
            } else {
                typed(y)
            };
            out(data_changelog::generate_atom_feed(&releases, &options))
        }
        "release/data-changelog.prependChangelogEntry" => {
            out(data_changelog::prepend_changelog_entry(s(x), s(y)))
        }
        "release/prepare.nextRelease" => out(prepare::next_release(s(x))?),
        "release/prepare.bumpManifests" => out(prepare::bump_manifests(&typed(x), s(y), s(z))?),
        "release/prepare.releaseNotes" => out(prepare::release_notes(
            s(x),
            &typed::<Vec<prepare::MergedPull>>(y),
            s(z),
        )),
        "safety/anomaly.hasContent" => out(anomaly::has_content(x)),
        "safety/anomaly.sourceHash" => out(anomaly::source_hash(x, opt(y))),
        "safety/anomaly.changeSignatures" => out(anomaly::change_signatures(x, y)),
        "safety/anomaly.detectAnomalies" => out(anomaly::detect_anomalies(
            Some(x).filter(|v| !v.is_null()),
            Some(y).filter(|v| !v.is_null()),
            &array(z),
        )?),
        "safety/anomaly.quarantine" => {
            let prior = (!x.is_null()).then(|| typed::<anomaly::Pending>(x));
            let items = a.get(4).map(typed).unwrap_or_default();
            let result = anomaly::quarantine(
                prior.as_ref(),
                opt(y),
                &typed::<Vec<String>>(z),
                arg(3).as_bool().unwrap_or(false),
                items,
            );
            let only = result.only.clone();
            let mut value = serde_json::to_value(result)?;
            if let Some(only) = only {
                value["only"] = set(&only.into_iter().collect::<Vec<_>>());
            }
            Ok(value)
        }
        "safety/budget.cleanBatch" => out(budget::clean_batch(n(x), n(y))),
        "safety/budget.limitFor" => out(budget::limit_for(s(x), n(y))),
        "safety/budget.budget" => out(budget::budget(x, n(y), z)),
        "rule-checks/gates.requiredGates" => {
            out(gates::required_gates(gates::RuleKind::RegistryFlag, y))
        }
        "coverage/runtimes.deadlineMatchesOfficial" => {
            out(runtimes::deadline_matches_official(opt(x), &typed(y)))
        }
        "coverage/runtimes.assessRuntime" => {
            let rules: Vec<RegistryRule> = typed(y);
            out(runtimes::assess_runtime(&typed(x), &rules)?)
        }
        "coverage/runtimes.formatCoverageText" => out(runtimes::format_coverage_text(&report(x))),
        "coverage/runtimes.formatCoverageTable" => out(runtimes::format_coverage_table(&report(x))),
        "coverage/runtimes.formatCoverageIssueBody" => {
            out(runtimes::format_coverage_issue_body(&runtime(x)))
        }
        "coverage/runtimes.coverageIssueTitle" => out(runtimes::coverage_issue_title(s(x))),
        "coverage/runtimes.coverageIssueMarker" => out(runtimes::coverage_issue_marker(s(x))),
        "importers/diff.fingerprint" => out(diff::fingerprint(x)),
        "importers/diff.overlayDraft" => {
            out(diff::overlay_draft(Some(x).filter(|v| !v.is_null()), y))
        }
        "importers/diff.componentRangeKey" => out(diff::component_range_key(x)),
        "importers/diff.supportContextClaimSignature" => {
            out(diff::support_context_claim_signature(x))
        }
        "importers/diff.diffDrafts" => {
            let acknowledged = a.get(2).map(typed).unwrap_or_default();
            out(diff::diff_drafts(x, y, &acknowledged)?)
        }
        "importers/diff.hasChanges" => out(diff::has_changes(x)),
        "importers/diff.renderDiffText" => out(diff::render_diff_text(x)),
        "importers/html.decodeEntities" => out(html::decode_entities(s(x))),
        "importers/html.stripHtml" => out(html::strip_html(s(x))),
        "importers/registry-text.publisher" => out(registry_text::publisher(s(x))),
        "importers/registry-text.noDeadline" => out(registry_text::no_deadline(s(x), date(y))),
        "importers/registry-text.noSuccessor" => out(registry_text::no_successor(s(x))),
        "importers/registry-text.deprecatedTitle" => {
            out(registry_text::deprecated_title(s(x), opt(y)))
        }
        "importers/registry-text.nugetSummary" => out(registry_text::nuget_summary(
            s(x),
            y.as_u64().unwrap_or(0),
            s(z),
            opt(arg(3)),
        )),
        "importers/registry-text.packagistSummary" => out(registry_text::packagist_summary(
            s(x),
            opt(y),
            z.as_bool().unwrap_or(false),
        )),
        "importers/vendor-lines.vendorLineRule" => out(vendor_lines::vendor_line_rule(
            s(x),
            s(y),
            s(z),
            s(arg(3)),
            s(arg(4)),
            s(arg(5)),
            s(arg(6)),
            arg(7),
            opt(arg(8)),
        )),
        "importers/vendor-lines.vendorPhasePair" => out(vendor_lines::vendor_phase_pair(x, y)),
        other => panic!("no replay for {other}"),
    }
}

/// The report types only serialize, so the recorded ones are rebuilt field by field.
fn runtime(value: &Value) -> runtimes::RuntimeCoverage {
    let kinds = [
        "missing-rule",
        "missing-scheduled",
        "incomplete-range",
        "deadline-mismatch",
    ];
    runtimes::RuntimeCoverage {
        runtime: s(&value["runtime"]).to_owned(),
        complete: value["complete"].as_bool().unwrap_or(false),
        coverage_limit: opt(&value["coverageLimit"]).map(str::to_owned),
        missing_lines: typed(&value["missingLines"]),
        missing_scheduled: typed(&value["missingScheduled"]),
        gaps: array(&value["gaps"])
            .iter()
            .map(|gap| runtimes::LineGap {
                runtime: s(&gap["runtime"]).to_owned(),
                line: s(&gap["line"]).to_owned(),
                kind: kinds
                    .into_iter()
                    .find(|kind| *kind == s(&gap["kind"]))
                    .expect("a kind"),
                detail: s(&gap["detail"]).to_owned(),
            })
            .collect(),
    }
}

fn report(value: &Value) -> runtimes::CoverageReport {
    runtimes::CoverageReport {
        runtimes: array(&value["runtimes"]).iter().map(runtime).collect(),
        complete: value["complete"].as_bool().unwrap_or(false),
    }
}

/// Headings are a set, so their order is not compared.
fn settle(name: &str, mut value: Value) -> Value {
    if name == "docs/markdown.extractHeadings"
        && let Some(items) = value["$set"].as_array_mut()
    {
        items.sort_by_key(|item| s(item).to_owned());
    }
    value
}

#[test]
fn answers_as_typescript_did() {
    let path = concat!(env!("CARGO_MANIFEST_DIR"), "/tests/fixtures/e11a.json");
    let cases: Vec<Value> = serde_json::from_str(&std::fs::read_to_string(path).unwrap()).unwrap();
    assert!(cases.len() > 1000);
    let mut wrong = Vec::new();
    for case in &cases {
        let name = s(&case["f"]);
        let arguments = array(&case["a"]);
        let shown = case["a"].to_string();
        if SKIPPED
            .iter()
            .any(|(f, part)| *f == name && shown.contains(part))
        {
            continue;
        }
        let answer = std::panic::catch_unwind(|| call(name, &arguments));
        let got = match answer {
            Ok(Ok(value)) => json!({ "r": value }),
            Ok(Err(error)) => json!({ "e": error.0 }),
            Err(_) => json!({ "panic": true }),
        };
        let expected = match case.get("e") {
            Some(error) => json!({ "e": error }),
            None => json!({ "r": settle(name, case["r"].clone()) }),
        };
        if got != expected {
            wrong.push(format!(
                "{name}\n  args {:.300}\n  want {:.400}\n  got  {:.400}",
                shown,
                expected.to_string(),
                got.to_string()
            ));
        }
    }
    let mut seen = std::collections::HashMap::new();
    let first: Vec<&String> = wrong
        .iter()
        .filter(|w| {
            let count = seen
                .entry(w.split('\n').next().unwrap_or_default().to_owned())
                .or_insert(0);
            *count += 1;
            *count <= 2
        })
        .collect();
    assert!(
        wrong.is_empty(),
        "{} of {} calls differ: {seen:#?}\n{}",
        wrong.len(),
        cases.len(),
        first
            .iter()
            .map(|w| w.as_str())
            .collect::<Vec<_>>()
            .join("\n")
    );
}
