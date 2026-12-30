//! Ported from `src/cli/contract.ts`: the dispatch table. The standalone commands parse their own arguments.

use crate::cli::cache;
use crate::cli::commands::*;
use crate::cli::context::CommandContext;
use crate::cli::release_log;
use crate::errors::EbbError;

pub type Command = fn(&mut CommandContext<'_>) -> Result<u8, EbbError>;

/// `commands`. `mcp` is dispatched before the output options are read.
pub fn find_command(name: &str) -> Option<Command> {
    if name.to_lowercase().starts_with("pkg:") || name.contains('/') {
        return Some(check::run_check);
    }
    Some(match name {
        "check" => check::run_check,
        "as-of" => as_of::run_as_of,
        "check-all" => check_all::run_check_all,
        "bridge" => bridge::run_bridge,
        "replacement" => replacement::run_replacement,
        "versions" => versions::run_versions,
        "rules" => rules::run_rules,
        "upcoming" => upcoming::run_upcoming,
        "forecast" => forecast::run_forecast,
        "recent" => recent::run_recent,
        "timeline" => timeline::run_timeline,
        "stale" => stale::run_stale,
        "sources" => sources::run_sources,
        "verify" => verify::run_verify,
        "update" => update::run_update,
        "diff" => diff::run_diff,
        "decision-diff" => decision_diff::run_decision_diff,
        "data-status" => data_status::run_data_status,
        "cache" => cache::run_cache,
        "release-log" => release_log::run_release_log,
        _ => return None,
    })
}
