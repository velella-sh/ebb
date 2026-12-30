//! Ported from `src/cli/cache.ts`.

use std::path::{Path, PathBuf};

use chrono::{DateTime, SecondsFormat, Utc};
use serde_json::{Value, json};

use crate::cache_paths::default_cache_directory;
use crate::cli::context::{CommandContext, OutputFormat};
use crate::cli::errors::{CliErrorOptions, write_cli_error};
use crate::cli::format::show;
use crate::errors::{EbbError, EbbErrorCode};
use crate::validate::discover::resolve;

fn format_bytes(bytes: u64) -> String {
    const KIB: u64 = 1024;
    // `toFixed(1)`: a tie goes up.
    let tenths = |unit: u64| {
        let tenths = (bytes * 10 + unit / 2) / unit;
        format!("{}.{}", tenths / 10, tenths % 10)
    };
    if bytes < KIB {
        format!("{bytes} B")
    } else if bytes < KIB * KIB {
        format!("{} KB", tenths(KIB))
    } else {
        format!("{} MB", tenths(KIB * KIB))
    }
}

/// A version directory is named for its day.
fn is_version(name: &str) -> bool {
    let bytes = name.as_bytes();
    bytes.len() >= 10
        && bytes[..10].iter().enumerate().all(|(at, byte)| match at {
            4 | 7 => *byte == b'.',
            _ => byte.is_ascii_digit(),
        })
}

/// In name order, as `readdirSync` lists them.
fn entries(directory: &Path) -> std::io::Result<Vec<std::fs::DirEntry>> {
    let mut found = std::fs::read_dir(directory)?.collect::<std::io::Result<Vec<_>>>()?;
    found.sort_by_key(std::fs::DirEntry::file_name);
    Ok(found)
}

/// Whether a directory looks like an Ebb cache, so that a wrong `EBB_DATA_DIR` deletes nothing.
pub fn looks_like_ebb_cache(cache: &str, explicit: bool) -> bool {
    if !explicit {
        return true;
    }
    let cwd = std::env::current_dir().unwrap_or_default();
    let resolved = resolve(&cwd, Path::new(cache));
    let home = std::env::home_dir().unwrap_or_default();
    if resolved.parent().is_none()
        || resolved == home
        || resolved == resolve(&cwd, &std::env::temp_dir())
    {
        return false;
    }
    if resolved.to_string_lossy().to_lowercase().contains("ebb") {
        return true;
    }
    let data = resolved.join("data");
    ["active.json", "previous.json", "release-log.jsonl"]
        .iter()
        .any(|name| data.join(name).exists())
        || entries(&data).is_ok_and(|found| {
            found
                .iter()
                .any(|entry| is_version(&entry.file_name().to_string_lossy()))
        })
}

fn collect_files(directory: &Path, base: &Path, files: &mut Vec<(String, u64)>) {
    // An unreadable directory or file is left out.
    for entry in entries(directory).unwrap_or_default() {
        let path = entry.path();
        let Ok(kind) = entry.file_type() else {
            continue;
        };
        if kind.is_dir() {
            collect_files(&path, base, files);
        } else if kind.is_file()
            && let Ok(found) = entry.metadata()
        {
            let relative = path.strip_prefix(base).unwrap_or(&path);
            files.push((relative.to_string_lossy().replace('\\', "/"), found.len()));
        }
    }
}

fn read_json(path: &Path) -> Option<Value> {
    serde_json::from_slice(&std::fs::read(path).ok()?).ok()
}

fn clear(context: &mut CommandContext<'_>, cache: &str) -> u8 {
    let json = context.format == OutputFormat::Json;
    let explicit = std::env::var_os("EBB_DATA_DIR").is_some_and(|v| !v.is_empty());
    if !looks_like_ebb_cache(cache, explicit) {
        let error = EbbError::new(
            EbbErrorCode::Internal,
            format!(
                "Refusing to clear cache: \"{cache}\" does not look like an Ebb cache directory."
            ),
        );
        let options = CliErrorOptions {
            json,
            exit: Some(2),
            remedy: Some("Set EBB_DATA_DIR to the Ebb cache you intend to clear."),
            ..CliErrorOptions::default()
        };
        return write_cli_error(context.io.stderr, &error, options);
    }

    let data = Path::new(cache).join("data");
    if !data.exists() {
        context.out("Cache is empty: nothing to clear.\n");
        return 0;
    }

    let removed = (|| -> std::io::Result<Vec<String>> {
        let mut removed = Vec::new();
        let versions: Vec<String> = entries(&data)?
            .iter()
            .filter(|entry| entry.file_type().is_ok_and(|kind| kind.is_dir()))
            .map(|entry| entry.file_name().to_string_lossy().into_owned())
            .filter(|name| is_version(name))
            .collect();
        if !versions.is_empty() {
            removed.push(format!("cached data for {}", versions.join(", ")));
        }
        let previous = data.join("previous.json");
        if previous.exists() {
            removed.push(match read_json(&previous) {
                Some(found) => {
                    let version = found.get("version").filter(|v| !v.is_null());
                    let version = version.map_or_else(|| "unknown".to_owned(), show);
                    format!("rollback copy ({version})")
                }
                None => "rollback copy".to_owned(),
            });
        }
        for (name, what) in [
            ("active.json", "active version marker"),
            ("releases-etag.txt", "cached etag"),
            ("release-log.jsonl", "release log"),
        ] {
            if data.join(name).exists() {
                removed.push(what.to_owned());
            }
        }
        std::fs::remove_dir_all(&data)?;
        Ok(removed)
    })();
    match removed {
        Ok(removed) => {
            let what = if removed.is_empty() {
                "all cached data".to_owned()
            } else {
                removed.join(", ")
            };
            context.out(&format!("Cleared cache in \"{cache}\": removed {what}.\n"));
            0
        }
        Err(error) => {
            let about = format!("Failed to clear cache directory \"{cache}\"");
            let options = CliErrorOptions {
                json,
                exit: Some(1),
                context: Some(&about),
                remedy: Some("Check the cache directory permissions."),
                ..CliErrorOptions::default()
            };
            write_cli_error(context.io.stderr, &error.into(), options)
        }
    }
}

fn info(context: &mut CommandContext<'_>, cache: &str) {
    let json = context.format == OutputFormat::Json;
    let data: PathBuf = Path::new(cache).join("data");
    let mut files = Vec::new();
    collect_files(&data, Path::new(cache), &mut files);
    if files.is_empty() {
        if json {
            context.out_json(&json!({ "cacheDirectory": cache, "empty": true }));
        } else {
            context.out("Cache is empty.\n");
        }
        return;
    }

    let active = read_json(&data.join("active.json"));
    let active = active.and_then(|found| found["version"].as_str().map(str::to_owned));
    let (mut created, mut fetched) = (Value::Null, None);
    if let Some(version) = active.as_deref().filter(|v| !v.is_empty()) {
        let bundle = data.join(version).join("bundle.json");
        if let Some(found) = read_json(&bundle) {
            created = found["manifest"]["createdAt"].clone();
        }
        fetched = std::fs::metadata(&bundle)
            .and_then(|found| found.modified())
            .ok()
            .map(|at| DateTime::<Utc>::from(at).to_rfc3339_opts(SecondsFormat::Millis, true));
    }
    let total: u64 = files.iter().map(|(_, size)| size).sum();

    if json {
        let files: Vec<Value> = files
            .iter()
            .map(|(path, size)| json!({ "path": path, "size": size }))
            .collect();
        context.out_json(&json!({
            "cacheDirectory": cache,
            "empty": false,
            "version": active,
            "createdAt": created,
            "fetchedAt": fetched,
            "totalSize": total,
            "files": files,
        }));
        return;
    }

    let mut lines = vec![
        format!("Cache directory: {cache}"),
        format!("Active version:  {}", active.as_deref().unwrap_or("none")),
    ];
    lines.extend(fetched.map(|at| format!("Date fetched:    {at}")));
    if created.as_str().is_some_and(|at| !at.is_empty()) {
        lines.push(format!("Date created:    {}", show(&created)));
    }
    lines.push("Files:".to_owned());
    lines.extend(
        files
            .iter()
            .map(|(path, size)| format!("  {path} ({})", format_bytes(*size))),
    );
    lines.push(format!("Total size:      {}", format_bytes(total)));
    context.out(&(lines.join("\n") + "\n"));
}

pub fn run_cache(context: &mut CommandContext<'_>) -> Result<u8, EbbError> {
    let cache = default_cache_directory();
    match context.positionals.get(1).map_or("info", String::as_str) {
        // Print the directory path without creating it.
        "path" => context.out(&format!("{cache}\n")),
        "clear" => return Ok(clear(context, &cache)),
        "info" => info(context, &cache),
        other => {
            let error = EbbError::new(
                EbbErrorCode::Internal,
                format!("Unknown cache subcommand \"{other}\"."),
            );
            let options = CliErrorOptions {
                json: context.format == OutputFormat::Json,
                exit: Some(2),
                remedy: Some("Use \"path\", \"info\", or \"clear\"."),
                ..CliErrorOptions::default()
            };
            return Ok(write_cli_error(context.io.stderr, &error, options));
        }
    }
    Ok(0)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn sizes_round_as_to_fixed() {
        assert_eq!(format_bytes(1023), "1023 B");
        assert_eq!(format_bytes(1280), "1.3 KB");
        assert_eq!(format_bytes(3 * 1024 * 1024), "3.0 MB");
    }

    #[test]
    fn refuses_directories_that_are_not_a_cache() {
        assert!(!looks_like_ebb_cache("/", true));
        assert!(!looks_like_ebb_cache(
            &std::env::temp_dir().display().to_string(),
            true
        ));
        assert!(looks_like_ebb_cache("/nowhere/ebb-cache", true));
        assert!(!looks_like_ebb_cache("/nowhere/other", true));
    }
}
