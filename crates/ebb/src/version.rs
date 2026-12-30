//! Ported from `src/version.ts`.

/// This Ebb release. Kept equal to `package.json` by a test.
pub const VERSION: &str = env!("CARGO_PKG_VERSION");

#[cfg(test)]
mod tests {
    #[test]
    fn version_is_the_version_in_package_json() {
        let manifest: serde_json::Value =
            serde_json::from_str(include_str!("../../../package.json")).unwrap();
        assert_eq!(manifest["version"], super::VERSION);
    }
}
