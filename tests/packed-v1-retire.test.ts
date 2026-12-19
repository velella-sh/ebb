import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { packageTarball } from "./package-tarball.js";

test("packed buildDataBundle defaults to v1 and announces the v2 migration", (t) => {
  const root = mkdtempSync(join(tmpdir(), "ebb-v1-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const tarball = packageTarball(process.cwd(), root);
  const pkg = join(root, "node_modules/@velella/ebb");
  mkdirSync(pkg, { recursive: true });
  execFileSync("tar", ["-xzf", tarball, "--strip-components=1", "-C", pkg]);
  const consumer = `
    import { buildDataBundle } from "@velella/ebb/data-bundle";
    const bundle = await buildDataBundle({
      root: "node_modules/@velella/ebb",
      createdAt: "2026-12-19T00:00:00Z",
      minimumEbbVersion: "0.2.6"
    });
    console.log(bundle.manifest.schemaVersion);
  `;
  const result = spawnSync(process.execPath, ["--input-type=module", "-e", consumer], { cwd: root, encoding: "utf8" });
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stdout.trim(), "ebb.data-bundle.v1");
  assert.match(result.stderr, /EBB_BUNDLE_V1.*DeprecationWarning.*deprecated.*0\.2\.7.*format: "v2"/);
});
