//! Ported from `src/cli/format/text.ts`.

use std::collections::HashSet;

use serde_json::Value;

use super::color::Colors;
use super::maintenance::maintenance_lines;
use super::{dated, days_left, list, plural, present, show, text};
use crate::data_status::DataStatus;
use crate::site_routes::canonical_rule_url;
use crate::types::result::CheckAllItem;

#[derive(Clone, Copy)]
pub struct TextFormatOptions<'a> {
    pub colors: Colors,
    pub data_status: Option<&'a DataStatus>,
    pub as_of: Option<&'a str>,
}

/// The two lines on the data under a verdict. `lead` separates them from the findings.
fn data_lines(lines: &mut Vec<String>, c: Colors, status: Option<&DataStatus>, lead: &str) {
    let Some(s) = status else {
        return;
    };
    lines.push(c.dim(&format!(
        "{lead}Data: {} ({}), {}d old (reviewed {})",
        s.source, s.version, s.age_days, s.reviewed_through
    )));
    if s.stale {
        lines.push(c.yellow(&format!(
            "⚠ Warning: Data is {}d old (exceeds {}d threshold). Run 'ebb update' to refresh.",
            s.age_days, s.stale_after_days
        )));
    }
}

fn extended_support(result: &Value) -> Option<String> {
    let until = present(&result["extendedSupportUntil"])?;
    let found = list(&result["matches"])
        .iter()
        .find(|m| m["date"] == until || text(&m["ruleId"]).contains("extended-support"));
    let title = found.and_then(|m| present(&m["sources"][0]["title"]));
    let title = title.map_or_else(String::new, |title| format!(" ({title})"));
    Some(format!("Extended support until {until}{title}"))
}

pub fn format_check_text(
    purl: &str,
    version: &str,
    result: &Value,
    options: &TextFormatOptions,
    no_deadline_rule_ids: &HashSet<String>,
) -> String {
    let c = options.colors;
    let mut lines = Vec::new();
    let status = text(&result["status"]);
    if status == "ok" || status == "no-data" {
        lines.push(if status == "ok" {
            format!("{} {purl}@{version} is ok", c.green("✓"))
        } else {
            let why = match result["reason"].as_str() {
                Some("before-oldest-line") => "This version is older than the oldest finished release line Ebb knows for this component. This is not evidence of support.".to_owned(),
                Some("support-not-stated") => format!(
                    "The vendor does not say whether this release line is supported ({}). This is not evidence of support.",
                    show(&result["supportStatement"]["url"])
                ),
                _ => "Ebb has no lifecycle data for this component. This is not evidence of support.".to_owned(),
            };
            format!("{} {purl}@{version}: no-data\n  {why}", c.yellow("?"))
        });
        let maintenance = maintenance_lines(&result["unmaintainedEvidence"]);
        lines.extend(maintenance.iter().map(|line| format!("  {line}")));
        data_lines(&mut lines, c, options.data_status, "");
        return lines.join("\n") + "\n";
    }

    let icon = if status == "scheduled" {
        c.yellow("⚠")
    } else {
        c.red("✖")
    };
    lines.push(format!("{icon} {purl}@{version}: {status}"));
    let maintenance = maintenance_lines(&result["unmaintainedEvidence"]);
    lines.extend(maintenance.iter().map(|line| format!("  {line}")));
    lines.extend(extended_support(result).map(|line| format!("  {line}")));

    for found in list(&result["matches"]) {
        let rule_id = show(&found["ruleId"]);
        lines.push(format!("  Rule: {rule_id}"));
        if let Some(url) = canonical_rule_url(&rule_id) {
            lines.push(format!("  Lifecycle evidence: {url}"));
        }
        if let Some(confidence) = present(&found["confidence"]) {
            lines.push(format!("  Confidence: {confidence}"));
        }
        let date = dated(found, "date").map_or_else(String::new, |date| format!(" ({date})"));
        let days = days_left(found).map_or_else(String::new, |days| format!(" [{days} days left]"));
        lines.push(format!("  Event: {}{date}{days}", show(&found["event"])));
        if present(&found["date"]).is_none() && no_deadline_rule_ids.contains(&rule_id) {
            lines.push("  Deadline: no date announced by the vendor".to_owned());
        }
        if let Some(replacement) = present(&found["replacement"]) {
            lines.push(format!("  Replacement: {replacement}"));
        }
        let sources = list(&found["sources"]);
        if !sources.is_empty() {
            lines.push("  Sources:".to_owned());
            lines.extend(sources.iter().map(|s| format!("    - {}", show(&s["url"]))));
        }
    }
    data_lines(&mut lines, c, options.data_status, "\n");
    lines.join("\n") + "\n"
}

pub fn format_check_all_text(
    items: &[CheckAllItem],
    outcome: &Value,
    options: &TextFormatOptions,
) -> String {
    let c = options.colors;
    let mut lines = Vec::new();
    if let Some(as_of) = options.as_of.filter(|day| !day.is_empty()) {
        lines.push(format!("Ebb lifecycle check (as of {as_of}):\n"));
    }
    for (index, result) in list(&outcome["results"]).iter().enumerate() {
        let status = text(&result["status"]);
        if status == "error" {
            lines.push(format!(
                "{} [{}] {}",
                c.red("✖"),
                show(&result["index"]),
                show(&result["message"])
            ));
            continue;
        }
        let label = items.get(index).map_or_else(
            || format!("item {index}"),
            |item| format!("{}@{}", item.purl, item.version),
        );
        if status == "ok" {
            lines.push(format!("{} {label}: ok", c.green("✓")));
        } else if status == "no-data" {
            lines.push(format!("{} {label}: no-data", c.yellow("?")));
        } else {
            let icon = if status == "scheduled" {
                c.yellow("⚠")
            } else {
                c.red("✖")
            };
            let matches = list(&result["matches"]);
            let ids: Vec<String> = matches.iter().map(|m| show(&m["ruleId"])).collect();
            let ids = ids.join(", ");
            let ids = if ids.is_empty() {
                ids
            } else {
                format!(" ({ids})")
            };
            lines.push(format!("{icon} {label}: {status}{ids}"));
            lines.extend(extended_support(result).map(|line| format!("    {line}")));
            let first = |key: &str| matches.iter().find_map(|m| present(&m[key]));
            if let Some(confidence) = first("confidence") {
                lines.push(format!("    Confidence: {confidence}"));
            }
            if let Some(found) = matches.iter().find(|m| !m["daysLeft"].is_null()) {
                lines.push(format!(
                    "    Days left: {} days left",
                    show(&found["daysLeft"])
                ));
            }
            if let Some(replacement) = first("replacement") {
                lines.push(format!("    Replacement: {replacement}"));
            }
            let sourced = matches.iter().find(|m| !list(&m["sources"]).is_empty());
            if let Some(url) = sourced.and_then(|m| present(&m["sources"][0]["url"])) {
                lines.push(format!("    Source: {url}"));
            }
        }
        let maintenance = maintenance_lines(&result["unmaintainedEvidence"]);
        lines.extend(maintenance.iter().map(|line| format!("    {line}")));
    }

    let summary = &outcome["summary"];
    lines.push(format!("\nSummary ({} total):", show(&summary["total"])));
    let counts = &summary["byStatus"];
    lines.push(format!("  ok:          {}", show(&counts["ok"])));
    for (key, label) in [
        ("no-data", "no-data:     "),
        ("deprecated", "deprecated:  "),
        ("unsupported", "unsupported: "),
        ("end-of-life", "end-of-life: "),
        ("removed", "removed:     "),
        ("scheduled", "scheduled:   "),
    ] {
        if counts[key].as_u64() > Some(0) {
            lines.push(format!("  {label}{}", show(&counts[key])));
        }
    }
    if summary["errors"].as_u64() > Some(0) {
        lines.push(format!("  errors:      {}", show(&summary["errors"])));
    }
    data_lines(&mut lines, c, options.data_status, "\n");
    lines.join("\n") + "\n"
}

pub fn format_replacement_text(purl: &str, version: &str, details: &Value) -> String {
    let replacement = present(&details["replacement"]);
    if details["noSuccessor"].is_object() {
        let mut lines = vec![
            format!("The vendor names no successor for {purl}@{version}."),
            format!("  Source: {}", show(&details["noSuccessor"]["source"])),
        ];
        lines.extend(replacement.map(str::to_owned));
        return lines.join("\n") + "\n";
    }
    let Some(replacement) = replacement else {
        return format!("No suggested replacement for {purl}@{version}\n");
    };
    let mut lines = vec![replacement.to_owned()];
    for item in list(&details["replacements"]) {
        let vers = present(&item["vers"]).map_or_else(String::new, |v| format!(" ({v})"));
        let note = present(&item["note"]).map_or_else(String::new, |n| format!(" - {n}"));
        lines.push(format!(
            "  - {}: {}{vers} [{}]{note}",
            show(&item["name"]),
            show(&item["purl"]),
            show(&item["kind"])
        ));
    }
    lines.join("\n") + "\n"
}

pub fn format_rules_text(purl: &str, rules: &[&Value]) -> String {
    if rules.is_empty() {
        return format!("No rules found for {purl}.\n");
    }
    let s = if rules.len() == 1 { "" } else { "s" };
    let mut lines = vec![format!("Found {} rule{s} for {purl}:", rules.len())];
    for rule in rules {
        lines.push(format!(
            "- {} [{}]",
            show(&rule["id"]),
            show(&rule["event"])
        ));
        lines.push(format!("    Versions: {}", show(&rule["vers"])));
        if present(&rule["deadline"]).is_some() {
            let month = rule.get("endOfLifeMonth").filter(|m| !m.is_null());
            lines.push(format!(
                "    Deadline: {}",
                show(month.unwrap_or(&rule["deadline"]))
            ));
        }
        if let Some(replacement) = present(&rule["replacement"]) {
            lines.push(format!("    Replacement: {replacement}"));
        }
        if let Some(url) = present(&rule["sources"][0]["url"]) {
            lines.push(format!("    Source: {url}"));
        }
    }
    lines.join("\n") + "\n"
}

fn severity(c: Colors, level: &str) -> String {
    match level {
        "critical" | "high" => c.red(level),
        "medium" => c.yellow(level),
        _ => c.dim(level),
    }
}

/// `upcoming` and `recent` differ only in their words and in the day count.
fn deadlines(
    result: &Value,
    colors: Colors,
    title: &str,
    bound: (&str, &str),
    age: (&str, &str),
    none: &str,
) -> String {
    let count = &result["count"];
    let mut lines = vec![format!(
        "{title} deadlines within {} (as of {}, {} {}): {} event{}",
        show(&result["within"]),
        show(&result["asOf"]),
        bound.0,
        show(&result[bound.1]),
        show(count),
        plural(count)
    )];
    if list(&result["items"]).is_empty() {
        lines.push(format!("\nNo {none} deadlines found within this window.\n"));
        return lines.join("\n");
    }
    lines.push(String::new());
    for item in list(&result["items"]) {
        let when = if item["datePrecision"] == "month" {
            dated(item, "deadline").unwrap_or_default()
        } else {
            format!(
                "{} ({}d {})",
                show(&item["deadline"]),
                show(&item[age.0]),
                age.1
            )
        };
        let estimated = if item["estimated"] == true {
            " [estimated]"
        } else {
            ""
        };
        lines.push(format!(
            "- {when} [{}] {}{estimated}",
            severity(colors, text(&item["severity"])),
            show(&item["purl"])
        ));
        lines.push(format!(
            "    Rule: {} ({}) - {}",
            show(&item["ruleId"]),
            show(&item["event"]),
            show(&item["title"])
        ));
        if let Some(replacement) = present(&item["replacement"]) {
            lines.push(format!("    Replacement: {replacement}"));
        }
    }
    lines.join("\n") + "\n"
}

pub fn format_upcoming_text(result: &Value, colors: Colors) -> String {
    deadlines(
        result,
        colors,
        "Upcoming",
        ("until", "until"),
        ("daysLeft", "left"),
        "upcoming",
    )
}

pub fn format_recent_text(result: &Value, colors: Colors) -> String {
    deadlines(
        result,
        colors,
        "Recent",
        ("since", "since"),
        ("daysAgo", "ago"),
        "recent",
    )
}

pub fn format_forecast_text(forecast: &Value, colors: Colors) -> String {
    let mut lines = vec![
        format!(
            "Forecast from {} to {} ({} month{}): {} event{}",
            show(&forecast["today"]),
            show(&forecast["until"]),
            show(&forecast["months"]),
            plural(&forecast["months"]),
            show(&forecast["total"]),
            plural(&forecast["total"])
        ),
        String::new(),
    ];
    if list(&forecast["groups"]).is_empty() {
        lines.push("No dated lifecycle events found in this window.\n".to_owned());
        return lines.join("\n");
    }
    for group in list(&forecast["groups"]) {
        lines.push(show(&group["month"]));
        for event in list(&group["events"]) {
            lines.push(format!(
                "  {}  {} [{}] ({})",
                show(&event["date"]),
                show(&event["title"]),
                severity(colors, text(&event["severity"])),
                show(&event["ruleId"])
            ));
        }
        lines.push(String::new());
    }
    lines.join("\n")
}
