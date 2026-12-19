import { VERSION } from "../version.js";
import { EbbError } from "../errors.js";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

export interface InstalledPackageMeta {
  name: string;
  version: string;
}

/**
 * Reads the installed package metadata or the release version bundled in remote modules.
 */
export function readInstalledPackageMeta(fromUrl: string = import.meta.url): InstalledPackageMeta {
  // JSR modules can load directly from HTTPS without an installed package directory.
  if (/^https?:\/\//.test(fromUrl)) return { name: "@velella/ebb", version: VERSION };
  const require = createRequire(fromUrl);
  let pkgPath: string;
  try {
    pkgPath = require.resolve("@velella/ebb/package.json");
  } catch {
    // Fallback when resolution is unavailable (unusual test layouts).
    pkgPath = join(dirname(fileURLToPath(fromUrl)), "..", "..", "..", "package.json");
  }
  const pkg = JSON.parse(readFileSync(pkgPath, "utf8")) as { name?: string; version?: string };
  if (typeof pkg.name !== "string" || typeof pkg.version !== "string") {
    throw new EbbError("package-file-not-found", `Invalid package metadata at ${pkgPath}`);
  }
  return { name: pkg.name, version: pkg.version };
}
