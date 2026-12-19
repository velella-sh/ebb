import assert from "node:assert/strict";
import { readFile, writeFile } from "node:fs/promises";
import { test } from "node:test";
import { bundledRouteIds, canonicalRuleUrl, unpackRuleRoutes, type PackedRoutes } from "../../src/site-routes.js";
import { packRuleRoutes, unpackSignedCatalogue } from "../../tools/site-data/pack-routes.js";
import { publicRuleRoutes, signedRouteCount } from "../../tools/site-data/public-rule-routes.js";
import { spawnSync } from "node:child_process";
import { join } from "node:path";

test("packed route dictionary preserves the entire signed catalogue and rejects unpublished IDs", async () => {
  const entireCatalogue = unpackSignedCatalogue(publicRuleRoutes);
  assert.equal(entireCatalogue.size, signedRouteCount);
  const bundled = bundledRouteIds("registry");
  const packed = JSON.parse(await readFile("dist/src/public-rule-routes.json", "utf8")) as PackedRoutes;
  assert.deepEqual(unpackRuleRoutes(packed, bundled), entireCatalogue);
  for (const [id, slug] of entireCatalogue) {
    assert.equal(canonicalRuleUrl(id), `https://velella.sh/ebb/rules/${slug}/`);
  }
  for (const id of bundled.filter((id) => !entireCatalogue.has(id))) {
    assert.equal(canonicalRuleUrl(id), undefined);
  }
  assert.equal(canonicalRuleUrl("unpublished.fixture"), undefined);
});

test("historical or updated-data IDs absent from this package retain exact signed routes and aliases", () => {
  const installed = ["current.rule", "current.unpublished"];
  const signed = new Map([
    ["current.rule", "current-rule"],
    ["old.rule", "former-locked-slug"],
    ["updated.rule", "updated-rule"],
  ]);
  const packed = packRuleRoutes(signed, installed);
  assert.deepEqual(unpackRuleRoutes(packed, installed), signed);
  assert.throws(() => unpackRuleRoutes(packed, [...installed, "unknown"]), /dictionary/);
});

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
