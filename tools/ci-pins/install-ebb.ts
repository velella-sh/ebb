// Run in a disposable consumer directory. Lock the exact candidate bytes before
// npm reads them, including when exercising the published registry URL.
import { createHash } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { capture, check, isMain, run } from "../process/exec.ts";

export function installEbb(archive: string, published?: string, cwd = process.cwd()) {
  check(!existsSync(join(cwd, "package-lock.json")), "Run in a directory without package-lock.json.");
  const file = resolve(cwd, archive);
  const integrity = `sha512-${createHash("sha512").update(readFileSync(file)).digest("base64")}`;
  const manifest = JSON.parse(capture("tar", ["-xOf", file, "package/package.json"]));
  const { name, version, bin } = manifest;
  check(name === "@velella/ebb" && !Object.keys(manifest.dependencies ?? {}).length, "Unexpected package archive.");
  let resolved = `file:${archive}`;
  let spec = resolved;
  if (published !== undefined) {
    const candidate = JSON.parse(readFileSync(resolve(cwd, published), "utf8"));
    check(candidate.integrity === integrity, "Published integrity differs from the candidate.");
    resolved = candidate.tarball;
    check(resolved === `https://registry.npmjs.org/@velella/ebb/-/ebb-${version}.tgz`, "Unexpected tarball URL.");
    spec = version;
  }
  const packagePath = join(cwd, "package.json");
  const root = existsSync(packagePath) ? JSON.parse(readFileSync(packagePath, "utf8")) : {};
  root.dependencies = { ...root.dependencies, "@velella/ebb": spec };
  writeFileSync(packagePath, `${JSON.stringify(root, null, 2)}\n`);
  const lock = {
    lockfileVersion: 3,
    packages: { "": root, "node_modules/@velella/ebb": { version, bin, resolved, integrity } },
  };
  writeFileSync(join(cwd, "package-lock.json"), `${JSON.stringify(lock, null, 2)}\n`);
  run("npm", ["ci", `--offline=${published === undefined}`, "--ignore-scripts", "--no-audit", "--no-fund"], { cwd });
}

if (isMain(import.meta.url)) {
  const [archive, published] = process.argv.slice(2);
  check(archive, "Expected an absolute path to the Ebb tarball");
  installEbb(archive, published);
}
