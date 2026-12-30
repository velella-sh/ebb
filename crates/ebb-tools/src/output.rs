//! Files the tools write.

use crate::Result;
use serde::Serialize;
use std::path::Path;

/// `JSON.stringify(value, null, 2)` and a final newline.
pub fn json_text(value: &impl Serialize) -> Result<String> {
    Ok(serde_json::to_string_pretty(value)? + "\n")
}

/// Replaces the file in one step, so a failed run never leaves half of it.
pub fn write_file(path: &Path, contents: impl AsRef<[u8]>) -> Result<()> {
    let mut temporary = path.as_os_str().to_owned();
    temporary.push(format!(".{}.tmp", std::process::id()));
    let written =
        std::fs::write(&temporary, contents).and_then(|()| std::fs::rename(&temporary, path));
    if written.is_err() {
        // Best effort: the write error is the one to report.
        let _ = std::fs::remove_file(&temporary);
    }
    Ok(written?)
}
