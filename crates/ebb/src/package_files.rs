//! Ported from `src/package-files.ts`. Rust has no module URL, so the walk starts at a directory.

use crate::errors::{EbbError, EbbErrorCode};
use std::path::{Path, PathBuf};

pub fn find_package_file(path: &str, start: &Path) -> Result<PathBuf, EbbError> {
    let mut directory = std::path::absolute(start)?;
    loop {
        let candidate = directory.join(path);
        match std::fs::metadata(&candidate) {
            Ok(_) => return Ok(candidate),
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => {}
            Err(error) => return Err(error.into()),
        }
        if !directory.pop() {
            return Err(EbbError::new(
                EbbErrorCode::PackageFileNotFound,
                format!("Ebb package file not found: {path}"),
            ));
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn missing_file_is_package_file_not_found() {
        let name = "nonexistent-file-that-does-not-exist.xyz";
        let error = find_package_file(name, Path::new("/")).unwrap_err();
        assert_eq!(error.code, EbbErrorCode::PackageFileNotFound);
        assert!(
            error
                .message
                .contains(&format!("Ebb package file not found: {name}"))
        );
    }

    #[test]
    fn walks_up() {
        let start = Path::new(env!("CARGO_MANIFEST_DIR")).join("src");
        assert!(find_package_file("Cargo.toml", &start).unwrap().is_file());
    }
}
