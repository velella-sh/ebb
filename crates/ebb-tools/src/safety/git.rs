//! Ported from `tools/safety/git.ts`.

use crate::{Error, Result};
use std::path::Path;
use std::process::Command;

/// The output of one git command.
pub fn git(arguments: &[&str], directory: Option<&Path>) -> Result<String> {
    let mut command = Command::new("git");
    command.args(arguments);
    if let Some(directory) = directory {
        command.current_dir(directory);
    }
    let output = command.output()?;
    if !output.status.success() {
        return Err(Error(format!(
            "Command failed: git {}\n{}",
            arguments.join(" "),
            String::from_utf8_lossy(&output.stderr)
        )));
    }
    Ok(String::from_utf8_lossy(&output.stdout).into_owned())
}

/// Paths that differ between two revisions, without rename detection.
pub fn changed_files(base: &str, head: Option<&str>) -> Result<Vec<String>> {
    let head = head.unwrap_or("HEAD");
    let out = git(
        &[
            "diff",
            "--no-renames",
            "--name-only",
            "-z",
            base,
            head,
            "--",
        ],
        None,
    )?;
    Ok(out
        .split('\0')
        .filter(|path| !path.is_empty())
        .map(str::to_owned)
        .collect())
}
