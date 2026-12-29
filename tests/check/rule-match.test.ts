import assert from "node:assert/strict";
import { test } from "node:test";
import { buildSync } from "esbuild";
import { ruleCovers, ruleCoversRange } from "../../src/entry/purl.js";
import { VersError } from "../../src/vers.js";

const rule = (vers: string, purl = "pkg:npm/example") => ({ purl, vers });

test("ruleCovers normalises a version as check does", () => {
  const range = rule("vers:npm/>=1.0.0|<2.0.0");
  assert.equal(ruleCovers(range, " v1.2.0+build "), true);
  assert.equal(ruleCovers(range, "2.0.0"), false);
  assert.throws(() => ruleCovers(range, "  "), VersError);
  assert.throws(() => ruleCovers(rule("vers:semver/<5.0.0", "pkg:githubactions/a/b"), "a".repeat(40)), VersError);
});

test("ruleCoversRange answers all, part, none or no data", () => {
  const range = rule("vers:npm/>=1.0.0|<2.0.0");
  assert.equal(ruleCoversRange(range, "vers:npm/>=1.2.0|<1.3.0"), "affected");
  assert.equal(ruleCoversRange(range, "vers:npm/>=1.2.0"), "partly-affected");
  assert.equal(ruleCoversRange(range, "vers:npm/>=2.0.0"), "unaffected");
  assert.equal(ruleCoversRange(range, "vers:pypi/>=1.0"), "no-data");
  assert.throws(() => ruleCoversRange(range, ">=1.0.0"), VersError);
});

test("an npm range does not count prereleases npm cannot pick", () => {
  const esm = rule("vers:npm/7.18.6|7.21.4-esm|7.21.4-esm.1");
  assert.equal(ruleCoversRange(esm, "vers:npm/>=7.18.7"), "unaffected");
  assert.equal(ruleCoversRange(esm, "vers:npm/>=7.21.4-esm|<7.21.4"), "partly-affected");
  assert.equal(ruleCoversRange(esm, "vers:semver/>=7.18.7"), "partly-affected");
  assert.equal(ruleCoversRange(rule("vers:npm/1.0.0|1.0.1"), "vers:npm/>=1.0.0|<=1.0.1"), "affected");
});

test("the two functions add at most 2 KB minified over versContains", () => {
  const size = (names: string) =>
    buildSync({
      stdin: { contents: `export { ${names} } from "./dist/src/entry/purl.js";`, resolveDir: "." },
      bundle: true,
      minify: true,
      format: "esm",
      platform: "browser",
      write: false,
    }).outputFiles[0]!.contents.length;
  assert.ok(size("versContains, ruleCovers, ruleCoversRange") - size("versContains") <= 2048);
});
