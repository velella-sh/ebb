import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { packageTarball } from "./package-tarball.js";

test("packed buildDataBundle defaults to v2 and omits the registered retirements", (t) => {
  const root = mkdtempSync(join(tmpdir(), "ebb-v2-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const tarball = packageTarball(process.cwd(), root);
  const pkg = join(root, "node_modules/@velella/ebb");
  execFileSync("npm", ["install", "--offline", "--ignore-scripts", "--no-audit", "--no-fund", tarball], { cwd: root });
  for (const schema of ["rule", "data-bundle"])
    assert.equal(existsSync(join(pkg, "schemas", schema + ".v1.schema.json")), false);
  const consumer = `
    import assert from "node:assert/strict";
    import * as api from "@velella/ebb/data-bundle";
    assert.equal("DATA_BUNDLE_V1_SCHEMA_VERSION" in api,false);
    assert.deepEqual(api.SUPPORTED_BUNDLE_SCHEMA_VERSIONS,["ebb.data-bundle.v2"]);
    assert.equal(api.DATA_BUNDLE_SCHEMA_VERSION,api.DATA_BUNDLE_V2_SCHEMA_VERSION);
    const bundle = await api.buildDataBundle({
      root: "node_modules/@velella/ebb",
      createdAt: "2026-12-19T00:00:00Z",
      minimumEbbVersion: "0.2.7"
    });
    assert.equal(bundle.manifest.schemaVersion,"ebb.data-bundle.v2");
    assert.equal(bundle.manifest.sequence,1);
    for(const file of Object.values(bundle.files)) for(const rule of file.rules ?? []){
      assert(!("x-release-line-deadlines" in rule));
      for(const [key,hints] of Object.entries(rule)) if(key.startsWith("x-")){
        assert(!("endOfLifeMonth" in hints));
        for(const field of Object.keys(hints)) assert(!["x-npm.package","x-dart.package","x-github-actions.action","x-ical.sequence","x-usage.scope","x-ruby.estimated"].includes(key+"."+field));
      }
    }
  `;
  const result = spawnSync(process.execPath, ["--input-type=module", "-e", consumer], { cwd: root, encoding: "utf8" });
  assert.equal(result.status, 0, result.stderr);
  assert.doesNotMatch(result.stderr, /EBB_BUNDLE_V1/);
});
