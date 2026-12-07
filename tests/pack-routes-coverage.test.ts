import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { test } from "node:test";

import { packRuleRoutes, unpackSignedCatalogue } from "../tools/site-data/pack-routes.js";

test("unpackSignedCatalogue expands prefixes, explicit slugs and bare ids", () => {
  const routes = unpackSignedCatalogue("npm.package a:one b:Custom-Slug\n x.y:z\n");
  assert.equal(routes.get("npm.package.a"), "one");
  assert.equal(routes.get("npm.package.b"), "Custom-Slug");
  assert.equal(routes.get("x.y"), "z");
  assert.equal(unpackSignedCatalogue("solo").get("solo"), undefined);
});

test("packRuleRoutes records exclusions, additions and slug overrides", () => {
  const routes = new Map([
    ["a.one", "a-one"],
    ["a.two", "custom"],
    ["new.rule", "new-rule"],
  ]);
  const packed = packRuleRoutes(routes, ["a.one", "a.two", "gone.rule"]);
  assert.deepEqual(packed.excluded, ["gone.rule"]);
  assert.deepEqual(packed.additional, ["new.rule"]);
  assert.deepEqual(packed.overrides, { "a.two": "custom" });
  assert.equal(typeof packed.baseline, "string");
});

test("the pack script regenerates the built route file deterministically", async () => {
  const built = join(process.cwd(), "dist", "src", "public-rule-routes.json");
  const before = await readFile(built, "utf8");
  try {
    const run = spawnSync(process.execPath, [join(process.cwd(), "dist", "tools", "site-data", "pack-routes.js")], {
      encoding: "utf8",
    });
    assert.equal(run.status, 0, run.stderr);
    assert.equal(await readFile(built, "utf8"), before);
  } finally {
    await writeFile(built, before);
  }
});
