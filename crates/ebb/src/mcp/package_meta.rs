//! Ported from `src/mcp/package-meta.ts`. The binary has no installed package to read, so both are built in.

use crate::version::VERSION;

pub struct InstalledPackageMeta {
    pub name: &'static str,
    pub version: &'static str,
}

pub fn read_installed_package_meta() -> InstalledPackageMeta {
    InstalledPackageMeta {
        name: "@velella/ebb",
        version: VERSION,
    }
}
