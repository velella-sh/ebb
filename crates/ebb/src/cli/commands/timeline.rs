//! Ported from `src/cli/commands/timeline.ts`.

use serde_json::Value;

use crate::cli::context::{CommandContext, OutputFormat};
use crate::cli::format::{list, show};
use crate::cli::input::extract_purl_and_version;
use crate::errors::{EbbError, EbbErrorCode};
use crate::timeline::{TimelineOptions, timeline};

fn boundary(milestone: &Value) -> String {
    let range = &milestone["range"];
    if range.is_object() {
        return format!("{}..{}", show(&range["from"]), show(&range["to"]));
    }
    milestone["date"].as_str().unwrap_or("unknown").to_owned()
}

fn head(document: &Value) -> (String, String) {
    let query = &document["query"];
    // `${undefined}`: a query without a version still names it.
    let version = query
        .get("version")
        .map_or_else(|| "undefined".to_owned(), show);
    (
        format!("{}@{version}", show(&query["purl"])),
        show(&query["asOf"]),
    )
}

fn format_text(document: &Value) -> String {
    let (subject, as_of) = head(document);
    let mut lines = vec![
        format!("Lifecycle consequences for {subject} as of {as_of}"),
        String::new(),
        "Milestones:".to_owned(),
    ];
    if list(&document["milestones"]).is_empty() {
        lines.push("  (none)".to_owned());
    }
    for milestone in list(&document["milestones"]) {
        lines.push(format!(
            "  {}  {}  {}/{}  [{}]  {}  {} ({})",
            boundary(milestone),
            show(&milestone["event"]),
            show(&milestone["operation"]),
            show(&milestone["scope"]),
            show(&milestone["projection"]),
            show(&milestone["id"]),
            show(&milestone["source"]["url"]),
            show(&milestone["source"]["pointer"])
        ));
    }
    lines.extend([String::new(), "Operations:".to_owned()]);
    if list(&document["operations"]).is_empty() {
        lines.push("  (none)".to_owned());
    }
    for operation in list(&document["operations"]) {
        lines.push(format!(
            "  {}/{}: {} — {}",
            show(&operation["operation"]),
            show(&operation["scope"]),
            show(&operation["status"]),
            show(&operation["reason"])
        ));
    }
    lines.join("\n") + "\n"
}

fn format_markdown(document: &Value) -> String {
    let (subject, as_of) = head(document);
    let mut lines = vec![
        format!("## Lifecycle consequences for `{subject}`"),
        String::new(),
        format!("As of {as_of}."),
        String::new(),
        "| Date | Event | Operation | Scope | Projection | Source |".to_owned(),
        "| --- | --- | --- | --- | --- | --- |".to_owned(),
    ];
    if list(&document["milestones"]).is_empty() {
        lines.push("| — | — | — | — | — | — |".to_owned());
    }
    for milestone in list(&document["milestones"]) {
        lines.push(format!(
            "| {} | `{}` | `{}` | `{}` | `{}` | [{}]({}) `{}` |",
            boundary(milestone),
            show(&milestone["event"]),
            show(&milestone["operation"]),
            show(&milestone["scope"]),
            show(&milestone["projection"]),
            show(&milestone["source"]["title"]),
            show(&milestone["source"]["url"]),
            show(&milestone["source"]["pointer"])
        ));
    }
    lines.extend([
        String::new(),
        "| Operation | Scope | Status | Reason |".to_owned(),
        "| --- | --- | --- | --- |".to_owned(),
    ]);
    if list(&document["operations"]).is_empty() {
        lines.push("| — | — | — | — |".to_owned());
    }
    for operation in list(&document["operations"]) {
        lines.push(format!(
            "| `{}` | `{}` | `{}` | {} |",
            show(&operation["operation"]),
            show(&operation["scope"]),
            show(&operation["status"]),
            show(&operation["reason"])
        ));
    }
    lines.join("\n") + "\n"
}

pub fn run_timeline(context: &mut CommandContext<'_>) -> Result<u8, EbbError> {
    let subcommand = context.first == "timeline";
    let Some(purl_arg) = context.positional(usize::from(subcommand)) else {
        return Ok(context.input_error(
            EbbErrorCode::InvalidPurl,
            "Missing package argument.",
            Some("Usage: ebb timeline <purl> [version]"),
        ));
    };
    let version_arg = context.positional(1 + usize::from(subcommand));
    let (purl, version) = extract_purl_and_version(&purl_arg, version_arg.as_deref());
    let options = TimelineOptions {
        as_of: context.values.as_of.as_deref().filter(|a| !a.is_empty()),
        rules: None,
    };
    let document = timeline(&purl, version.as_deref(), &options)?;

    match context.format {
        OutputFormat::Json => context.out_json(&document),
        OutputFormat::Markdown => context.out(&format_markdown(&document)),
        _ => context.out(&format_text(&document)),
    }
    Ok(0)
}
