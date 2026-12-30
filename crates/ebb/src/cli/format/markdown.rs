//! Ported from `src/cli/format/markdown.ts`.

use serde_json::Value;

use super::maintenance::maintenance_lines;
use super::{dated, days_left, list, plural, present, show, text};
use crate::data_status::DataStatus;
use crate::site_routes::canonical_rule_url;
use crate::types::result::CheckAllItem;

fn status_emoji(status: &str) -> String {
    let mark = match status {
        "ok" => "✅",
        "no-data" => "❔",
        "scheduled" => "⚠️",
        _ => "❌",
    };
    format!("{mark} {status}")
}

fn footer(s: &DataStatus) -> String {
    format!(
        "---\n*Lifecycle data: {} ({}) · {}d old (reviewed through {})*",
        s.source, s.version, s.age_days, s.reviewed_through
    )
}

fn stale_warning(s: &DataStatus) -> String {
    format!(
        "> ⚠️ **Warning:** Lifecycle data is {} days old (exceeds {}d freshness threshold). Run `ebb update` to refresh.\n",
        s.age_days, s.stale_after_days
    )
}

fn trailing_data(lines: &mut Vec<String>, data_status: Option<&DataStatus>) {
    if let Some(s) = data_status {
        lines.push(format!("\n{}", footer(s)));
        if s.stale {
            lines.push(format!("\n{}", stale_warning(s)));
        }
    }
}

pub fn format_check_markdown(
    purl: &str,
    version: &str,
    result: &Value,
    data_status: Option<&DataStatus>,
) -> String {
    let mut lines = vec![format!("### Ebb Lifecycle Check: `{purl}@{version}`\n")];
    let status = text(&result["status"]);
    let subject = format!("`{purl}@{version}`");
    if status == "ok" || status == "no-data" {
        lines.push(if status == "ok" {
            format!("✅ {subject} is supported and has no known end-of-life or deprecation findings.\n")
        } else {
            match result["reason"].as_str() {
                Some("before-oldest-line") => format!("❔ {subject}: no-data. The version is older than the oldest finished release line Ebb knows for this component. This is not evidence of support.\n"),
                Some("support-not-stated") => format!(
                    "❔ {subject}: no-data. The vendor does not say whether this release line is supported ({}). This is not evidence of support.\n",
                    show(&result["supportStatement"]["url"])
                ),
                _ => format!("❔ {subject}: no-data. Ebb has no lifecycle data for this component. This is not evidence of support.\n"),
            }
        });
        let maintenance = maintenance_lines(&result["unmaintainedEvidence"]);
        lines.extend(maintenance.iter().map(|line| format!("- {line}")));
        if let Some(s) = data_status {
            lines.push(format!("{}\n", footer(s)));
            if s.stale {
                lines.push(stale_warning(s));
            }
        }
        return lines.join("\n");
    }

    lines.push("| Status | Event | Confidence | Days Left | Replacement | Rule |".to_owned());
    lines.push("| :--- | :--- | :--- | :--- | :--- | :--- |".to_owned());
    for found in list(&result["matches"]) {
        let date = dated(found, "date").map_or_else(String::new, |date| format!(" ({date})"));
        let confidence = found["confidence"].as_str().unwrap_or("-");
        let days = days_left(found).map_or_else(|| "-".to_owned(), |days| format!("{days} days"));
        let replacement =
            present(&found["replacement"]).map_or_else(|| "-".to_owned(), |r| format!("`{r}`"));
        let rule_id = show(&found["ruleId"]);
        let rule = match canonical_rule_url(&rule_id) {
            Some(url) => format!("[`{rule_id}`]({url})"),
            None => format!("`{rule_id}`"),
        };
        lines.push(format!(
            "| {} | {}{date} | {confidence} | {days} | {replacement} | {rule} |",
            status_emoji(status),
            show(&found["event"])
        ));
    }
    let maintenance = maintenance_lines(&result["unmaintainedEvidence"]);
    if !maintenance.is_empty() {
        lines.push(String::new());
        lines.extend(maintenance.iter().map(|line| format!("- {line}")));
    }
    let sources: Vec<&Value> = list(&result["matches"])
        .iter()
        .flat_map(|found| list(&found["sources"]))
        .collect();
    if !sources.is_empty() {
        lines.push("\n**Sources:**".to_owned());
        lines.extend(sources.iter().map(|s| format!("- <{}>", show(&s["url"]))));
    }
    trailing_data(&mut lines, data_status);
    lines.push(String::new());
    lines.join("\n")
}

pub fn format_check_all_markdown(
    items: &[CheckAllItem],
    outcome: &Value,
    data_status: Option<&DataStatus>,
    as_of: Option<&str>,
) -> String {
    let header = as_of.filter(|day| !day.is_empty()).map_or_else(
        || "### Ebb Lifecycle Check Summary\n".to_owned(),
        |day| format!("### Ebb Lifecycle Check Summary (as of {day})\n"),
    );
    let summary = &outcome["summary"];
    let counts = &summary["byStatus"];
    let mut lines = vec![
        header,
        "| Metric | Count |".to_owned(),
        "| :--- | :--- |".to_owned(),
        format!("| **Total Checked** | {} |", show(&summary["total"])),
        format!("| ✅ **ok** | {} |", show(&counts["ok"])),
    ];
    for (key, mark) in [
        ("no-data", "❔"),
        ("scheduled", "⚠️"),
        ("deprecated", "❌"),
        ("unsupported", "❌"),
        ("end-of-life", "❌"),
        ("removed", "❌"),
    ] {
        if counts[key].as_u64() > Some(0) {
            lines.push(format!("| {mark} **{key}** | {} |", show(&counts[key])));
        }
    }
    if summary["errors"].as_u64() > Some(0) {
        lines.push(format!("| ⚠️ **errors** | {} |", show(&summary["errors"])));
    }

    let mut findings = Vec::new();
    let mut maintenance = Vec::new();
    let mut finding = |cells: [String; 8]| findings.push(format!("| {} |", cells.join(" | ")));
    for (index, result) in list(&outcome["results"]).iter().enumerate() {
        let label = items.get(index).map_or_else(
            || format!("item {index}"),
            |item| format!("{}@{}", item.purl, item.version),
        );
        let status = text(&result["status"]);
        let name = format!("`{label}`");
        let dash = || "-".to_owned();
        if status == "error" {
            finding([
                name,
                status_emoji("error"),
                "error".to_owned(),
                dash(),
                dash(),
                dash(),
                dash(),
                show(&result["message"]),
            ]);
            continue;
        }
        let evidence = maintenance_lines(&result["unmaintainedEvidence"]);
        maintenance.extend(evidence.iter().map(|line| format!("- {name}: {line}")));
        if status == "ok" || status == "no-data" {
            continue;
        }
        for found in list(&result["matches"]) {
            let date = dated(found, "date").map_or_else(String::new, |date| format!(" ({date})"));
            finding([
                name.clone(),
                status_emoji(status),
                format!("{}{date}", show(&found["event"])),
                found["confidence"].as_str().unwrap_or("-").to_owned(),
                days_left(found).map_or_else(dash, |days| format!("{days} days")),
                present(&found["replacement"]).map_or_else(dash, |r| format!("`{r}`")),
                format!("`{}`", show(&found["ruleId"])),
                present(&found["sources"][0]["url"]).map_or_else(dash, |url| format!("<{url}>")),
            ]);
        }
    }
    if !findings.is_empty() {
        lines.push("\n#### Findings\n".to_owned());
        lines.push(
            "| Component | Status | Event | Confidence | Days Left | Replacement | Rule | Source |"
                .to_owned(),
        );
        lines.push("| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |".to_owned());
        lines.extend(findings);
    }
    if !maintenance.is_empty() {
        lines.push("\n#### Maintenance signals\n".to_owned());
        lines.extend(maintenance);
    }
    trailing_data(&mut lines, data_status);
    lines.push(String::new());
    lines.join("\n")
}

pub fn format_replacement_markdown(purl: &str, version: &str, details: &Value) -> String {
    let mut lines = vec![format!("### Replacement for `{purl}@{version}`\n")];
    let replacement = present(&details["replacement"]);
    if details["noSuccessor"].is_object() {
        lines.push(format!(
            "The vendor names no successor. [Vendor evidence](<{}>).\n",
            show(&details["noSuccessor"]["source"])
        ));
        lines.extend(replacement.map(|r| format!("{r}\n")));
    } else if let Some(replacement) = replacement {
        lines.push(format!("Suggested replacement: **`{replacement}`**\n"));
        let replacements = list(&details["replacements"]);
        for item in replacements {
            let vers = present(&item["vers"]).map_or_else(String::new, |v| format!(" `{v}`"));
            let note = present(&item["note"]).map_or_else(String::new, |n| format!(" - {n}"));
            lines.push(format!(
                "- **{}**: `{}`{vers} [{}]{note}",
                show(&item["name"]),
                show(&item["purl"]),
                show(&item["kind"])
            ));
        }
        if !replacements.is_empty() {
            lines.push(String::new());
        }
    } else {
        lines.push(format!(
            "No suggested replacement registered for `{purl}@{version}`.\n"
        ));
    }
    lines.join("\n")
}

pub fn format_rules_markdown(purl: &str, rules: &[&Value]) -> String {
    let mut lines = vec![format!("### Lifecycle Rules for `{purl}`\n")];
    if rules.is_empty() {
        lines.push(format!("No lifecycle rules found for `{purl}`.\n"));
        return lines.join("\n");
    }
    lines.push("| Rule ID | Event | Range | Deadline | Replacement |".to_owned());
    lines.push("| :--- | :--- | :--- | :--- | :--- |".to_owned());
    for rule in rules {
        let replacement =
            present(&rule["replacement"]).map_or_else(|| "-".to_owned(), |r| format!("`{r}`"));
        let deadline = ["endOfLifeMonth", "deadline"]
            .iter()
            .find_map(|key| rule.get(*key).filter(|v| !v.is_null()))
            .map_or_else(|| "-".to_owned(), show);
        lines.push(format!(
            "| `{}` | {} | `{}` | {deadline} | {replacement} |",
            show(&rule["id"]),
            show(&rule["event"]),
            show(&rule["vers"])
        ));
    }
    lines.push(String::new());
    lines.join("\n")
}

pub fn format_stale_markdown(result: &Value) -> String {
    let counts = &result["counts"];
    let mut lines = vec![
        "### Stale lifecycle rules".to_owned(),
        String::new(),
        format!("**As of:** `{}`  ", show(&result["asOf"])),
        format!("**Soon within:** `{}`  ", show(&result["soonWithin"])),
        format!(
            "**Counts:** {} stale · {} soon · {} fresh · {} total",
            show(&counts["stale"]),
            show(&counts["staleSoon"]),
            show(&counts["fresh"]),
            show(&counts["total"])
        ),
        String::new(),
    ];
    let (stale, soon) = (list(&result["stale"]), list(&result["staleSoon"]));
    if stale.is_empty() && soon.is_empty() {
        lines.push("No rules need review.\n".to_owned());
        return lines.join("\n");
    }
    for (entries, title, heading, key) in [
        (stale, "#### Already stale", "Age", "ageDays"),
        (
            soon,
            "#### Turning stale soon",
            "Stale in",
            "daysUntilStale",
        ),
    ] {
        if entries.is_empty() {
            continue;
        }
        lines.push(title.to_owned());
        lines.push(String::new());
        lines.push(format!("| Rule | Reviewed | {heading} | Window |"));
        lines.push("| :--- | :--- | ---: | ---: |".to_owned());
        for entry in entries {
            lines.push(format!(
                "| `{}` | `{}` | {}d | {}d |",
                show(&entry["ruleId"]),
                show(&entry["reviewedAt"]),
                show(&entry[key]),
                show(&entry["maxReviewAgeDays"])
            ));
        }
        lines.push(String::new());
    }
    lines.join("\n")
}

/// `upcoming` and `recent` differ only in their words and in the day count.
fn deadlines(result: &Value, title: &str, bound: &str, age: (&str, &str), none: &str) -> String {
    let mut lines = vec![
        format!("### {title} Lifecycle Deadlines"),
        String::new(),
        format!(
            "**Window:** `{}` (as of {}, {bound} {})  ",
            show(&result["within"]),
            show(&result["asOf"]),
            show(&result[bound])
        ),
        format!("**Total events:** {}", show(&result["count"])),
        String::new(),
    ];
    if list(&result["items"]).is_empty() {
        lines.push(format!("No {none} deadlines found within this window.\n"));
        return lines.join("\n");
    }
    lines.push(format!(
        "| Deadline | {} | Severity | PURL | Event | Replacement |",
        age.0
    ));
    lines.push("| :--- | :--- | :--- | :--- | :--- | :--- |".to_owned());
    for item in list(&result["items"]) {
        let replacement =
            present(&item["replacement"]).map_or_else(|| "-".to_owned(), |r| format!("`{r}`"));
        let estimated = if item["estimated"] == true {
            " *(estimated)*"
        } else {
            ""
        };
        let days = if item["datePrecision"] == "month" {
            "-".to_owned()
        } else {
            format!("{}d", show(&item[age.1]))
        };
        lines.push(format!(
            "| {}{estimated} | {days} | {} | `{}` | {} | {replacement} |",
            dated(item, "deadline").unwrap_or_default(),
            show(&item["severity"]),
            show(&item["purl"]),
            show(&item["event"])
        ));
    }
    lines.push(String::new());
    lines.join("\n")
}

pub fn format_upcoming_markdown(result: &Value) -> String {
    deadlines(
        result,
        "Upcoming",
        "until",
        ("Days Left", "daysLeft"),
        "upcoming",
    )
}

pub fn format_recent_markdown(result: &Value) -> String {
    deadlines(result, "Recent", "since", ("Days Ago", "daysAgo"), "recent")
}

pub fn format_forecast_markdown(forecast: &Value) -> String {
    let groups = list(&forecast["groups"]);
    let mut lines = vec![
        format!(
            "### Ebb Lifecycle Forecast ({} to {})\n",
            show(&forecast["today"]),
            show(&forecast["until"])
        ),
        format!(
            "Total events: **{}** across **{}** month{}.\n",
            show(&forecast["total"]),
            groups.len(),
            plural(&groups.len().into())
        ),
    ];
    if groups.is_empty() {
        lines.push("No dated lifecycle events found in this window.\n".to_owned());
        return lines.join("\n");
    }
    for group in groups {
        lines.push(format!("#### {}\n", show(&group["month"])));
        lines.push("| Date | Component | Severity | Rule |".to_owned());
        lines.push("| :--- | :--- | :--- | :--- |".to_owned());
        for event in list(&group["events"]) {
            lines.push(format!(
                "| {} | {} | {} | `{}` |",
                show(&event["date"]),
                show(&event["title"]),
                show(&event["severity"]),
                show(&event["ruleId"])
            ));
        }
        lines.push(String::new());
    }
    lines.join("\n")
}
