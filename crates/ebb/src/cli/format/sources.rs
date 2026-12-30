//! Ported from `src/cli/format/sources.ts`.

use serde_json::Value;

use super::color::Colors;
use super::{list, present, show, text};

fn reviewers(result: &Value) -> String {
    let reviewer = text(&result["reviewer"]);
    let people = list(&result["reviewers"]);
    if !reviewer.starts_with("ebb-gates@") && !people.is_empty() {
        people.iter().map(show).collect::<Vec<_>>().join(", ")
    } else {
        reviewer.to_owned()
    }
}

pub fn format_sources_text(result: &Value, c: Colors) -> String {
    let field = |label: &str, value: &str| format!("{} {value}", c.bold(label));
    let mut lines = vec![
        field("Rule:", &show(&result["ruleId"])),
        field("Ecosystem:", &show(&result["ecosystem"])),
        field("PURL:", &show(&result["purl"])),
        field("Event:", &show(&result["event"])),
        field("Title:", &show(&result["title"])),
    ];
    for (key, label) in [
        ("deadline", "Deadline:"),
        ("replacement", "Replacement:"),
        ("method", "Method:"),
    ] {
        lines.extend(present(&result[key]).map(|value| field(label, value)));
    }
    lines.push(field(
        "Reviewer:",
        &format!(
            "{} (reviewed: {}, observed: {})",
            reviewers(result),
            show(&result["reviewedAt"]),
            show(&result["observedAt"])
        ),
    ));
    if let Some(importer) = present(&result["importer"]) {
        let version = present(&result["importerVersion"]);
        let version = version.map_or_else(String::new, |v| format!(" ({v})"));
        lines.push(field("Importer:", &format!("{importer}{version}")));
    }
    lines.extend(present(&result["reviewDue"]).map(|due| field("Review due:", due)));
    if !list(&result["checks"]).is_empty() {
        lines.push(c.bold("Review checks:"));
        for check in list(&result["checks"]) {
            lines.push(format!(
                "  {}: {} ({}, {})",
                show(&check["check"]),
                show(&check["result"]),
                show(&check["at"]),
                show(&check["tool"])
            ));
        }
    }
    lines.push(String::new());

    let sources = list(&result["sources"]);
    lines.push(c.bold(&format!("Sources ({}):", sources.len())));
    let single = &result["singleSource"];
    if single.is_object() {
        lines.push(format!(
            "  Single source ({}): {}",
            show(&single["reason"]),
            show(&single["note"])
        ));
    }
    if sources.is_empty() {
        lines.push("  No sources recorded.".to_owned());
    }
    for (index, source) in sources.iter().enumerate() {
        let health = format!("[{}]", show(&source["health"]));
        let badge = if source["health"] == "ok" {
            c.green(&health)
        } else {
            c.yellow(&health)
        };
        lines.push(format!(
            "{}. {} {badge}",
            index + 1,
            c.bold(&show(&source["title"]))
        ));
        lines.push(format!("   URL: {}", show(&source["url"])));
        if let Some(archive) = present(&source["archiveUrl"]) {
            let at = present(&source["archivedAt"]);
            let at = at.map_or_else(String::new, |at| format!(" (archived: {at})"));
            lines.push(format!("   Archive: {archive}{at}"));
        }
        lines.extend(present(&source["accessedAt"]).map(|at| format!("   Accessed: {at}")));
        if index + 1 < sources.len() {
            lines.push(String::new());
        }
    }
    lines.join("\n") + "\n"
}

pub fn format_sources_markdown(result: &Value) -> String {
    let mut lines = vec![
        format!("# Sources for `{}`", show(&result["ruleId"])),
        String::new(),
        format!("- **Ecosystem:** {}", show(&result["ecosystem"])),
        format!("- **PURL:** `{}`", show(&result["purl"])),
        format!("- **Event:** `{}`", show(&result["event"])),
        format!("- **Title:** {}", show(&result["title"])),
    ];
    for (key, label) in [
        ("deadline", "Deadline"),
        ("replacement", "Replacement"),
        ("method", "Method"),
    ] {
        lines.extend(present(&result[key]).map(|value| format!("- **{label}:** `{value}`")));
    }
    lines.push(format!(
        "- **Reviewer:** {} (reviewed: `{}`, observed: `{}`)",
        reviewers(result),
        show(&result["reviewedAt"]),
        show(&result["observedAt"])
    ));
    if let Some(importer) = present(&result["importer"]) {
        let version = present(&result["importerVersion"]);
        let version = version.map_or_else(String::new, |v| format!(" (`{v}`)"));
        lines.push(format!("- **Importer:** `{importer}`{version}"));
    }
    lines.extend(present(&result["reviewDue"]).map(|due| format!("- **Review due:** {due}")));
    if !list(&result["checks"]).is_empty() {
        lines.extend([String::new(), "## Review checks".to_owned(), String::new()]);
        for check in list(&result["checks"]) {
            lines.push(format!(
                "- {}: {} ({}, {})",
                show(&check["check"]),
                show(&check["result"]),
                show(&check["at"]),
                show(&check["tool"])
            ));
        }
    }
    lines.push(String::new());

    let sources = list(&result["sources"]);
    lines.push(format!("## Evidence Sources ({})", sources.len()));
    lines.push(String::new());
    let single = &result["singleSource"];
    if single.is_object() {
        lines.push(format!(
            "Single source (`{}`): {}",
            show(&single["reason"]),
            show(&single["note"])
        ));
        lines.push(String::new());
    }
    if sources.is_empty() {
        lines.push("No sources recorded.".to_owned());
    }
    for (index, source) in sources.iter().enumerate() {
        lines.push(format!(
            "{}. **{}** `[{}]`",
            index + 1,
            show(&source["title"]),
            show(&source["health"])
        ));
        lines.push(format!("   - URL: <{}>", show(&source["url"])));
        if let Some(archive) = present(&source["archiveUrl"]) {
            let at = present(&source["archivedAt"]);
            let at = at.map_or_else(String::new, |at| format!(" (archived: `{at}`)"));
            lines.push(format!("   - Archive: <{archive}>{at}"));
        }
        lines.extend(present(&source["accessedAt"]).map(|at| format!("   - Accessed: `{at}`")));
    }
    lines.join("\n") + "\n"
}
