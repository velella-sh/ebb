//! Ported from `tools/coverage/runtimes.ts`: reviewed release lines against registry rules.
//! Never fetches the network.

use crate::js;
use crate::{Error, Result};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::path::Path;
use velella_ebb::purl::purl_identity;
use velella_ebb::registry::{deadline_for_version, registry_v2_issues, validate_registry_v2};
use velella_ebb::types::registry::RegistryRule;
use velella_ebb::vers::vers_contains_str;

pub use velella_ebb::rule_versions::rule_covers_line_range;

pub const EXIT_GAPS: u8 = 1;
pub const EXIT_ERROR: u8 = 2;

const TABLE_BEGIN: &str = "<!-- runtime-coverage:begin -->";
const TABLE_END: &str = "<!-- runtime-coverage:end -->";

/// Release-line end events only, not package deprecations or removals.
const END_EVENTS: [&str; 3] = ["end-of-life", "end-of-support", "scheduled-end-of-life"];
const SCHEDULED: &str = "scheduled-end-of-life";

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct ExpectedEnd {
    /// `YYYY-MM-DD`, or `YYYY-MM` when the source gives only the month.
    pub date: String,
    pub precision: String,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ExpectedLine {
    pub id: String,
    #[serde(default)]
    pub sample_version: String,
    /// The full release-line range that one end rule must cover.
    #[serde(default)]
    pub line_vers: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub first_released: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub end: Option<ExpectedEnd>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub extended_end: Option<ExpectedEnd>,
    /// `ended`, `supported` or `policy`.
    pub status: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub requires_scheduled: Option<bool>,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct OfficialImage {
    pub purl: String,
    pub registry: String,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ExpectedRuntime {
    pub runtime: String,
    pub purl: String,
    pub registry: String,
    /// `database` or `base-os`: outside the runtime forecast cohort.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub scope: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub official_image: Option<OfficialImage>,
    #[serde(default)]
    pub schedule_url: String,
    #[serde(default)]
    pub reviewed_at: String,
    #[serde(default)]
    pub sources: Vec<Value>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub coverage_limit: Option<String>,
    pub lines: Vec<ExpectedLine>,
}

#[derive(Debug, Serialize)]
pub struct LineGap {
    pub runtime: String,
    pub line: String,
    pub kind: &'static str,
    pub detail: String,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RuntimeCoverage {
    pub runtime: String,
    pub complete: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub coverage_limit: Option<String>,
    pub missing_lines: Vec<String>,
    pub missing_scheduled: Vec<String>,
    pub gaps: Vec<LineGap>,
}

#[derive(Debug, Serialize)]
pub struct CoverageReport {
    pub runtimes: Vec<RuntimeCoverage>,
    pub complete: bool,
}

/// Compares a registry deadline with the official end at its published precision.
pub fn deadline_matches_official(deadline: Option<&str>, end: &ExpectedEnd) -> bool {
    match deadline {
        None => false,
        Some(deadline) if end.precision == "month" => {
            deadline.len() >= 7 && deadline.get(..7) == Some(end.date.as_str())
        }
        Some(deadline) => deadline == end.date,
    }
}

fn event(rule: &RegistryRule) -> String {
    serde_json::to_value(rule.event)
        .ok()
        .and_then(|e| e.as_str().map(str::to_owned))
        .unwrap_or_default()
}

fn covers(rule: &RegistryRule, line: &str) -> Result<bool> {
    rule_covers_line_range(&rule.vers, line).map_err(|e| Error(e.message))
}

/// The gaps between one runtime's reviewed lines and its rules.
pub fn assess_runtime(
    expected: &ExpectedRuntime,
    rules: &[RegistryRule],
) -> Result<RuntimeCoverage> {
    let mut out = RuntimeCoverage {
        runtime: expected.runtime.clone(),
        complete: true,
        coverage_limit: expected.coverage_limit.clone(),
        missing_lines: Vec::new(),
        missing_scheduled: Vec::new(),
        gaps: Vec::new(),
    };
    if expected.coverage_limit.is_some() {
        return Ok(out);
    }
    for line in &expected.lines {
        let needs_scheduled = line.requires_scheduled == Some(true)
            || (line.status == "supported" && line.end.is_some());
        // Supported lines without a published end must not be forced into an end rule.
        if line.status == "policy" || (line.status == "supported" && !needs_scheduled) {
            continue;
        }
        let mut gap = |kind, detail: String| {
            out.gaps.push(LineGap {
                runtime: expected.runtime.clone(),
                line: line.id.clone(),
                kind,
                detail,
            });
        };
        let range = line.line_vers.as_str();
        if range.is_empty() {
            gap(
                "incomplete-range",
                format!(
                    "expected line {} is missing lineVers (full release-line range)",
                    line.id
                ),
            );
            out.missing_lines.push(line.id.clone());
            continue;
        }
        let mut covering = Vec::new();
        for rule in rules {
            if END_EVENTS.contains(&event(rule).as_str()) && covers(rule, range)? {
                covering.push(rule);
            }
        }
        if covering.is_empty() {
            let mut sample = false;
            for rule in rules {
                if END_EVENTS.contains(&event(rule).as_str())
                    && vers_contains_str(&rule.vers, &line.sample_version)
                        .map_err(|e| Error(e.message))?
                {
                    sample = true;
                    break;
                }
            }
            out.missing_lines.push(line.id.clone());
            if sample {
                gap(
                    "incomplete-range",
                    format!(
                        "end rule(s) match sample {}@{} but not full lineVers {range}",
                        expected.purl, line.sample_version
                    ),
                );
            } else {
                gap(
                    "missing-rule",
                    format!("no end rule covers {} lineVers {range}", expected.purl),
                );
            }
            continue;
        }
        let deadline = |rule: &RegistryRule| deadline_for_version(rule, &line.sample_version);
        let matches = |rule: &RegistryRule, end: &ExpectedEnd| {
            deadline_matches_official(deadline(rule).as_deref(), end)
        };
        let mut active = Vec::new();
        if line.extended_end.is_some() {
            for rule in rules {
                if event(rule) == "end-of-active-support" && covers(rule, range)? {
                    active.push(rule);
                }
            }
        }
        let final_end = if active.is_empty() {
            line.end.as_ref()
        } else {
            line.extended_end.as_ref()
        };
        if let Some(standard) = &line.end
            && !active.is_empty()
            && !active.iter().any(|rule| matches(rule, standard))
        {
            gap(
                "deadline-mismatch",
                format!(
                    "no end-of-active-support rule covering {range} matches official standard support end {}",
                    standard.date
                ),
            );
        }
        let listed = |rules: &[&&RegistryRule], format: &dyn Fn(&RegistryRule) -> String| {
            rules
                .iter()
                .map(|r| format(r))
                .collect::<Vec<_>>()
                .join(", ")
        };
        let scheduled: Vec<&&RegistryRule> =
            covering.iter().filter(|r| event(r) == SCHEDULED).collect();
        let date = final_end.map_or("?", |e| e.date.as_str());
        if needs_scheduled {
            // One scheduled rule must cover the line and match the official deadline.
            let fitting: Vec<&&&RegistryRule> = scheduled
                .iter()
                .filter(|r| final_end.is_some_and(|end| matches(r, end)))
                .collect();
            if fitting.is_empty() {
                if scheduled.is_empty() {
                    out.missing_scheduled.push(line.id.clone());
                    gap(
                        "missing-scheduled",
                        format!(
                            "supported line {} has official end {date} but no scheduled-end-of-life rule covering {range}",
                            line.id
                        ),
                    );
                } else {
                    let shown = listed(&covering.iter().collect::<Vec<_>>(), &|r| {
                        format!("{}:{}", event(r), r.deadline.as_deref().unwrap_or("(none)"))
                    });
                    let (date, precision) = final_end.map_or(("undefined", "undefined"), |e| {
                        (e.date.as_str(), e.precision.as_str())
                    });
                    gap(
                        "deadline-mismatch",
                        format!(
                            "no scheduled rule covering {range} matches official end {date} ({precision}); covering deadlines: {shown}"
                        ),
                    );
                }
            } else if let Some(end) = final_end
                && end.precision == "month"
                && !fitting
                    .iter()
                    .any(|r| r.end_of_life_month.as_deref() == Some(end.date.as_str()))
            {
                gap(
                    "deadline-mismatch",
                    format!(
                        "month-precision end {0} needs endOfLifeMonth={0} on the covering scheduled rule",
                        end.date
                    ),
                );
            }
        } else if let Some(end) = final_end
            && !scheduled.is_empty()
            && !scheduled.iter().any(|r| matches(r, end))
        {
            // An ended line's scheduled rule must still carry the official date.
            let shown = listed(&scheduled, &|r| {
                r.deadline.clone().unwrap_or_else(|| "(none)".to_owned())
            });
            gap(
                "deadline-mismatch",
                format!(
                    "official end {} ({}) does not match scheduled deadline(s) {shown}",
                    end.date, end.precision
                ),
            );
        }
    }
    out.complete = out.gaps.is_empty();
    Ok(out)
}

/// The expectation files; product scopes only when asked.
pub fn load_expected_runtimes(
    directory: &Path,
    include_products: bool,
) -> Result<Vec<ExpectedRuntime>> {
    let mut names = Vec::new();
    for entry in std::fs::read_dir(directory)? {
        let name = entry?.file_name().to_string_lossy().into_owned();
        // The Actions inventory in this directory belongs to coverage/actions.
        if name.ends_with(".json") && !name.starts_with("github-actions") {
            names.push(name);
        }
    }
    names.sort_by(|a, b| js::cmp(a, b));
    let mut out = Vec::new();
    for name in names {
        let text = std::fs::read_to_string(directory.join(&name))?;
        let value: Value = serde_json::from_str(&text)?;
        let complete = ["runtime", "purl", "registry"]
            .iter()
            .all(|key| value[*key].as_str().is_some_and(|v| !v.is_empty()));
        if !complete || !value["lines"].is_array() {
            return Err(Error(format!("{name} must be an ExpectedRuntime object")));
        }
        let expected: ExpectedRuntime = serde_json::from_value(value)?;
        if include_products || expected.scope.as_deref().is_none_or(str::is_empty) {
            out.push(expected);
        }
    }
    Ok(out)
}

/// The end rules of one component in one registry file.
pub fn load_registry_rules_for_root(
    root: &Path,
    file: &str,
    purl: &str,
    include_active_support: bool,
) -> Result<Vec<RegistryRule>> {
    let text = std::fs::read_to_string(root.join("registry").join(file))?;
    let value: Value = serde_json::from_str(&text)?;
    if !registry_v2_issues(&value).is_empty() {
        return Err(Error(format!("registry/{file} is invalid")));
    }
    let registry = validate_registry_v2(&value).map_err(|e| Error(e.message))?;
    let identity = purl_identity(purl).map_err(|e| Error(e.message))?;
    let mut rules = Vec::new();
    for rule in registry.rules {
        let symbol = rule
            .usage
            .iter()
            .flatten()
            .any(|m| serde_json::to_value(m).is_ok_and(|m| m["kind"] == "symbol"));
        let event = event(&rule);
        if !symbol
            && purl_identity(&rule.purl).map_err(|e| Error(e.message))? == identity
            && (END_EVENTS.contains(&event.as_str())
                || (include_active_support && event == "end-of-active-support"))
        {
            rules.push(rule);
        }
    }
    Ok(rules)
}

/// Every expectation under `root` against its registry.
pub fn check_runtime_coverage(root: &Path) -> Result<CoverageReport> {
    let mut runtimes = Vec::new();
    for entry in load_expected_runtimes(&root.join("tools/coverage/expected"), true)? {
        let rules = load_registry_rules_for_root(root, &entry.registry, &entry.purl, true)?;
        runtimes.push(assess_runtime(&entry, &rules)?);
        if let Some(image) = &entry.official_image {
            let mut official = entry.clone();
            official.purl = image.purl.clone();
            official.registry = image.registry.clone();
            official.runtime = format!("{} (official image)", entry.runtime);
            let rules = load_registry_rules_for_root(root, &image.registry, &image.purl, true)?;
            runtimes.push(assess_runtime(&official, &rules)?);
        }
    }
    let complete = runtimes.iter().all(|r| r.complete);
    Ok(CoverageReport { runtimes, complete })
}

fn limit(runtime: &RuntimeCoverage) -> Option<&str> {
    runtime.coverage_limit.as_deref().filter(|l| !l.is_empty())
}

/// The terminal report.
pub fn format_coverage_text(report: &CoverageReport) -> String {
    let mut lines = vec!["Runtime release-line coverage".to_owned(), String::new()];
    for runtime in &report.runtimes {
        if let Some(limit) = limit(runtime) {
            lines.push(format!("{}: complete (documented limit)", runtime.runtime));
            lines.push(format!("  {limit}"));
            continue;
        }
        if runtime.complete {
            lines.push(format!("{}: complete", runtime.runtime));
            continue;
        }
        lines.push(format!("{}: gaps", runtime.runtime));
        if !runtime.missing_lines.is_empty() {
            lines.push(format!(
                "  missing lines: {}",
                runtime.missing_lines.join(", ")
            ));
        }
        if !runtime.missing_scheduled.is_empty() {
            lines.push(format!(
                "  missing scheduled: {}",
                runtime.missing_scheduled.join(", ")
            ));
        }
        for gap in &runtime.gaps {
            if gap.kind == "deadline-mismatch" || gap.kind == "incomplete-range" {
                lines.push(format!("  {}: {} — {}", gap.kind, gap.line, gap.detail));
            }
        }
    }
    lines.push(String::new());
    lines.push(
        if report.complete {
            "All in-scope runtimes are complete."
        } else {
            "Coverage incomplete."
        }
        .to_owned(),
    );
    lines.join("\n") + "\n"
}

/// The Markdown table of the coverage page.
pub fn format_coverage_table(report: &CoverageReport) -> String {
    let mut rows = vec![
        "| Runtime | Status | Missing lines | Missing scheduled |".to_owned(),
        "| --- | --- | --- | --- |".to_owned(),
    ];
    let joined = |items: &[String]| {
        if items.is_empty() {
            "—".to_owned()
        } else {
            items.join(", ")
        }
    };
    for runtime in &report.runtimes {
        let status = if limit(runtime).is_some() {
            "limit"
        } else if runtime.complete {
            "complete"
        } else {
            "gaps"
        };
        rows.push(format!(
            "| {} | {status} | {} | {} |",
            runtime.runtime,
            joined(&runtime.missing_lines),
            joined(&runtime.missing_scheduled)
        ));
    }
    rows.join("\n") + "\n"
}

/// Rewrites the table between the markers of the coverage page.
pub fn write_coverage_doc(report: &CoverageReport, path: &Path) -> Result<()> {
    let existing = std::fs::read_to_string(path)?;
    let (begin, end) = (existing.find(TABLE_BEGIN), existing.find(TABLE_END));
    let (Some(begin), Some(end)) = (begin, end.filter(|end| Some(*end) >= begin)) else {
        return Err(Error(format!(
            "{} is missing runtime-coverage markers",
            path.display()
        )));
    };
    let next = format!(
        "{}\n\n{}\n{}",
        &existing[..begin + TABLE_BEGIN.len()],
        format_coverage_table(report),
        &existing[end..]
    );
    Ok(std::fs::write(path, next)?)
}

pub const COVERAGE_ISSUE_MARKER: &str = "<!-- ebb-runtime-coverage-gap -->";

/// The title of a gap issue.
pub fn coverage_issue_title(runtime: &str) -> String {
    format!("runtime coverage gap: {runtime}")
}

/// The line that dedupes open gap issues.
pub fn coverage_issue_marker(runtime: &str) -> String {
    format!("{COVERAGE_ISSUE_MARKER} runtime={runtime}")
}

/// The body of a gap issue.
pub fn format_coverage_issue_body(runtime: &RuntimeCoverage) -> String {
    let mut lines = vec![
        coverage_issue_marker(&runtime.runtime),
        String::new(),
        format!(
            "The offline runtime coverage checker found gaps for **{}**.",
            runtime.runtime
        ),
        String::new(),
        "This issue is opened by the weekly importers workflow. It does not edit `registry/`."
            .to_owned(),
        String::new(),
    ];
    let boxes = |ids: &[String]| {
        ids.iter()
            .map(|id| format!("- [ ] `{id}`"))
            .collect::<Vec<_>>()
            .join("\n")
    };
    for (title, ids) in [
        ("### Missing end rules", &runtime.missing_lines),
        ("### Missing scheduled rules", &runtime.missing_scheduled),
    ] {
        if !ids.is_empty() {
            lines.extend([title.to_owned(), String::new(), boxes(ids), String::new()]);
        }
    }
    let other: Vec<String> = runtime
        .gaps
        .iter()
        .filter(|g| g.kind == "deadline-mismatch" || g.kind == "incomplete-range")
        .map(|g| format!("- [ ] `{}` ({}): {}", g.line, g.kind, g.detail))
        .collect();
    if !other.is_empty() {
        lines.extend(["### Other gaps".to_owned(), String::new()]);
        lines.extend(other);
        lines.push(String::new());
    }
    lines.extend(
        [
            "### How to fix",
            "",
            "1. Read the official schedule URL on [`docs/coverage.md`](../blob/main/docs/coverage.md).",
            "2. Add or update rules in `registry/` from that source only.",
            "3. Refresh `tools/coverage/expected/` if the reviewed line list changed.",
            "4. Add cases and run `npm run lint:rules` and `node dist/tools/coverage/runtimes.js`.",
            "",
        ]
        .map(str::to_owned),
    );
    lines.join("\n") + "\n"
}

/// `runtimes [--write-docs]`, run at the repository root.
pub fn main(arguments: &[String]) -> Result<u8> {
    let report = check_runtime_coverage(Path::new("."))?;
    print!("{}", format_coverage_text(&report));
    if arguments.iter().any(|a| a == "--write-docs") {
        write_coverage_doc(&report, Path::new("docs/coverage.md"))?;
        println!("Updated docs/coverage.md");
    }
    Ok(if report.complete { 0 } else { EXIT_GAPS })
}
