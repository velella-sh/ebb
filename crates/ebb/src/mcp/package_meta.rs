//! Stub for `src/mcp/package-meta.ts`.
//!
//! Types to port: InstalledPackageMeta.

use crate::errors::EbbError;
use serde_json::Value;

/// TS: `readInstalledPackageMeta(fromUrl: string = import.meta.url): InstalledPackageMeta`
pub fn read_installed_package_meta(_from_url: Option<&str>) -> Result<Value, EbbError> {
    todo!()
}
