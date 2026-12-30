//! Ported from `src/cache-paths.ts`: where downloaded lifecycle data is cached.

use std::path::{Path, PathBuf};

/// `EBB_DATA_DIR`, else Ebb's folder in the platform's cache directory. `platform` is Node's `process.platform`.
pub fn cache_directory_for(
    env: &dyn Fn(&str) -> Option<String>,
    platform: &str,
    home: &str,
) -> String {
    if let Some(directory) = env("EBB_DATA_DIR").filter(|d| !d.is_empty()) {
        return directory;
    }
    let join = |base: &str, parts: &[&str]| {
        let mut path: PathBuf = Path::new(base).components().collect();
        path.extend(parts);
        path.to_string_lossy().into_owned()
    };
    match platform {
        "darwin" => join(home, &["Library", "Caches", "ebb"]),
        "win32" => {
            let local = env("LOCALAPPDATA").unwrap_or_else(|| join(home, &["AppData", "Local"]));
            join(&local, &["ebb", "Cache"])
        }
        _ => {
            let cache = env("XDG_CACHE_HOME").unwrap_or_else(|| join(home, &[".cache"]));
            join(&cache, &["ebb"])
        }
    }
}

pub fn default_cache_directory() -> String {
    let platform = match std::env::consts::OS {
        "macos" => "darwin",
        "windows" => "win32",
        other => other,
    };
    let home = std::env::home_dir()
        .map(|home| home.to_string_lossy().into_owned())
        .unwrap_or_default();
    cache_directory_for(&|name| std::env::var(name).ok(), platform, &home)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[cfg(unix)]
    #[test]
    fn follows_each_platform() {
        let none = |_: &str| None;
        assert_eq!(
            cache_directory_for(&none, "darwin", "/h"),
            "/h/Library/Caches/ebb"
        );
        assert_eq!(cache_directory_for(&none, "linux", "/h"), "/h/.cache/ebb");
        let data = |name: &str| (name == "EBB_DATA_DIR").then(|| "/d".to_owned());
        assert_eq!(cache_directory_for(&data, "linux", "/h"), "/d");
    }
}
