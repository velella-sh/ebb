//! Ported from `src/cli/format/timeline.ts`.

use serde_json::Value;

use super::{dated, list, present, show};
use crate::line_states::release_line_of;
use crate::purl::locale_compare;
use crate::types::result::CheckAllItem;

/// Official end dates beside release activity, one block per component. No color and no columns, so it
/// reads the same in a narrow terminal. Dated components come first, earliest first.
pub fn format_timeline_view(items: &[CheckAllItem], results: &[Value]) -> String {
    let mut blocks: Vec<(String, Vec<String>)> = items
        .iter()
        .zip(results)
        .map(|(CheckAllItem { purl, version }, result)| {
            let subject = if !version.is_empty() && !purl.contains(&format!("@{version}")) {
                format!("{purl}@{version}")
            } else {
                purl.clone()
            };
            let mut lines = vec![subject];
            let mut first = "9999-99-99".to_owned();
            if result["status"] == "error" {
                lines.push(format!("  not checked: {}", show(&result["code"])));
                return (first, lines);
            }
            let matches = list(&result["matches"]);
            // An undated rule adds nothing beside a dated one for the same event.
            let shown = matches.iter().filter(|m| {
                present(&m["date"]).is_some()
                    || !matches.iter().any(|other| {
                        other["event"] == m["event"] && present(&other["date"]).is_some()
                    })
            });
            for found in shown {
                if let Some(date) = present(&found["date"])
                    && date < first.as_str()
                {
                    first = date.to_owned();
                }
                let date = dated(found, "date").unwrap_or_else(|| "(no date)".to_owned());
                lines.push(format!("  official: {} {date}", show(&found["event"])));
            }
            if matches.is_empty() {
                let none = if result["status"] == "no-data" {
                    "no data"
                } else {
                    "none recorded"
                };
                lines.push(format!("  official: {none}"));
            }
            let state = &result["lineState"];
            if state.is_object() {
                lines.push(format!(
                    "  releases: {} (line {})",
                    show(&state["state"]),
                    show(&state["line"])
                ));
                lines.push(format!(
                    "    last {}, seen {}",
                    show(&state["date"]),
                    show(&state["observed"])
                ));
            } else {
                let line = release_line_of(version);
                let line = line.map_or_else(String::new, |line| format!(" (line {line})"));
                lines.push(format!("  releases: unknown{line}"));
            }
            (first, lines)
        })
        .collect();
    blocks.sort_by(|a, b| locale_compare(&a.0, &b.0));
    let mut all = vec![String::new(), "Timeline".to_owned()];
    for (_, lines) in blocks {
        all.push(String::new());
        all.extend(lines);
    }
    all.extend(
        [
            "",
            "quiet: no release in the past year.",
            "It is not end of life.",
            "",
        ]
        .map(str::to_owned),
    );
    all.join("\n")
}
