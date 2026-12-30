//! Ported from `src/cli/format/versions.ts`.

use serde_json::Value;

use super::color::Colors;
use super::{list, present, show, text};
use crate::registry::parse_day;

fn prediction_label(prediction: &Value) -> String {
    let end = &prediction["predictedEnd"];
    let month = parse_day(text(&end["date"])).map_or_else(
        || "Invalid Date".to_owned(),
        |day| day.format("%b %Y").to_string(),
    );
    format!(
        "{} predicted {month} ({} to {}, {} confidence)",
        show(&prediction["line"]),
        show(&end["low"]),
        show(&end["high"]),
        show(&prediction["confidence"])
    )
}

fn name(result: &Value) -> &str {
    result["purl"].as_str().unwrap_or("unknown")
}

/// Terminal output with a label for the recommendation and optional dimmed predictions.
pub fn format_versions_text(result: &Value, predicted: &[Value], colors: Colors) -> String {
    let yes = if result["complete"] == true {
        "yes"
    } else {
        "no"
    };
    let mut lines = vec![
        format!("{} as of {}", name(result), show(&result["asOf"])),
        format!("Complete coverage: {yes}"),
    ];
    let release_lines = list(&result["lines"]);
    if release_lines.is_empty() {
        lines.push("No release lines.".to_owned());
    } else {
        let width = release_lines
            .iter()
            .map(|line| text(&line["id"]).encode_utf16().count())
            .fold(4, usize::max);
        let row = |id: &str, status: &str, end: &str, rule: &str| {
            format!("{id:<width$}  {status:<8}  {end:<10}  {rule}")
        };
        lines.push(String::new());
        lines.push(row("Line", "Status", "End date", "Rule"));
        for line in release_lines {
            let end = line["endDate"].as_str().unwrap_or("no date");
            let mark = if result["recommendation"]["lineId"] == line["id"] {
                " recommended"
            } else {
                ""
            };
            lines.push(row(
                &show(&line["id"]),
                &show(&line["status"]),
                end,
                &(show(&line["ruleId"]) + mark),
            ));
        }
    }
    lines.push(String::new());
    lines.push(show(&result["reason"]));
    lines.extend(predicted.iter().map(|p| colors.dim(&prediction_label(p))));
    lines.extend(list(&result["notes"]).iter().map(show));
    let history = &result["history"];
    if !list(&history["lines"]).is_empty() {
        lines.extend(["", "Published release history", "Line  First  Latest"].map(str::to_owned));
        for line in list(&history["lines"]) {
            let latest = line["latest"].as_str().unwrap_or("unknown");
            lines.push(format!(
                "{}  {}  {latest}",
                show(&line["id"]),
                show(&line["first"])
            ));
        }
    }
    lines.extend(present(&history["gap"]).map(str::to_owned));
    lines.extend(
        present(&result["versionCommand"]).map(|command| format!("Installed version: {command}")),
    );
    lines.join("\n") + "\n"
}

/// A Markdown table. The recommended line is labelled in its own column.
pub fn format_versions_markdown(result: &Value, predicted: &[Value]) -> String {
    let yes = if result["complete"] == true {
        "yes"
    } else {
        "no"
    };
    let mut parts = vec![
        format!("### {}", name(result)),
        String::new(),
        format!("As of {}. Complete: {yes}.", show(&result["asOf"])),
        String::new(),
    ];
    let release_lines = list(&result["lines"]);
    if release_lines.is_empty() {
        parts.push("No release lines.".to_owned());
    } else {
        parts.push("| Line | Status | End | Rule | |".to_owned());
        parts.push("| --- | --- | --- | --- | --- |".to_owned());
        for line in release_lines {
            let mark = if result["recommendation"]["lineId"] == line["id"] {
                "recommended"
            } else {
                ""
            };
            parts.push(format!(
                "| {} | {} | {} | {} | {mark} |",
                show(&line["id"]),
                show(&line["status"]),
                line["endDate"].as_str().unwrap_or_default(),
                show(&line["ruleId"])
            ));
        }
    }
    parts.push(String::new());
    parts.push(show(&result["reason"]));
    parts.extend(
        predicted
            .iter()
            .map(|p| format!("- {}", prediction_label(p))),
    );
    parts.extend(
        list(&result["notes"])
            .iter()
            .map(|note| format!("- {}", show(note))),
    );
    let history = &result["history"];
    if !list(&history["lines"]).is_empty() {
        parts.extend(
            [
                "",
                "#### Published release history",
                "",
                "| Line | First | Latest |",
                "| --- | --- | --- |",
            ]
            .map(str::to_owned),
        );
        for line in list(&history["lines"]) {
            parts.push(format!(
                "| {} | {} | {} |",
                show(&line["id"]),
                show(&line["first"]),
                line["latest"].as_str().unwrap_or_default()
            ));
        }
    }
    if let Some(gap) = present(&history["gap"]) {
        parts.extend([String::new(), gap.to_owned()]);
    }
    if let Some(command) = present(&result["versionCommand"]) {
        parts.extend([String::new(), format!("Installed version: `{command}`")]);
    }
    parts.push(String::new());
    parts.join("\n")
}
