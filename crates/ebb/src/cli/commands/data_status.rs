//! Ported from `src/cli/commands/data-status.ts`.

use crate::cli::context::{CommandContext, OutputFormat};
use crate::errors::EbbError;

pub fn run_data_status(context: &mut CommandContext<'_>) -> Result<u8, EbbError> {
    let now = context.values.as_of.clone();
    let status = context.data_status(now.as_deref())?;
    let code = u8::from(status.stale);
    let origin = status.origin;
    let path = &status.cache_path;

    match context.format {
        OutputFormat::Json => context.out_json(&status),
        OutputFormat::Markdown => {
            let rollback = match (&status.rollback_version, status.has_rollback) {
                (_, false) => "No".to_owned(),
                (Some(version), true) if !version.is_empty() => format!("Yes (`{version}`)"),
                _ => "Yes".to_owned(),
            };
            let mut lines = vec![
                "### Ebb Lifecycle Data Status\n".to_owned(),
                format!("- **Source:** `{}` (`{}`)", status.source, status.version),
                format!("- **Origin:** `{origin}`"),
                format!("- **Cache Path:** `{path}`"),
                format!("- **Rollback Available:** {rollback}"),
                format!("- **Reviewed Through:** `{}`", status.reviewed_through),
                format!("- **Age:** {} days", status.age_days),
                format!("- **Stale Threshold:** {} days", status.stale_after_days),
                format!(
                    "- **Status:** {}",
                    if status.stale {
                        "❌ Stale"
                    } else {
                        "✅ Fresh"
                    }
                ),
            ];
            if !status.warnings.is_empty() {
                lines.push("\n**Warnings:**".to_owned());
                lines.extend(status.warnings.iter().map(|w| format!("- ⚠️ {w}")));
            }
            context.out(&(lines.join("\n") + "\n"));
        }
        _ => {
            let colors = context.colors;
            let rollback = match (&status.rollback_version, status.has_rollback) {
                (_, false) => "no".to_owned(),
                (Some(version), true) if !version.is_empty() => format!("yes ({version})"),
                _ => "yes".to_owned(),
            };
            let verdict = if status.stale {
                colors.yellow("stale")
            } else {
                colors.green("fresh")
            };
            let mut lines = vec![
                "Lifecycle data status:".to_owned(),
                format!("  Source:           {} ({})", status.source, status.version),
                format!("  Origin:           {origin}"),
                format!("  Cache path:       {path}"),
                format!("  Rollback copy:    {rollback}"),
                format!("  Reviewed through: {}", status.reviewed_through),
                format!("  Data age:         {} days", status.age_days),
                format!("  Freshness limit:  {} days", status.stale_after_days),
                format!("  Status:           {verdict}"),
            ];
            if !status.warnings.is_empty() {
                lines.push("  Warnings:".to_owned());
                lines.extend(
                    status
                        .warnings
                        .iter()
                        .map(|w| format!("    - {}", colors.yellow(w))),
                );
            }
            context.out(&(lines.join("\n") + "\n"));
        }
    }
    Ok(code)
}
