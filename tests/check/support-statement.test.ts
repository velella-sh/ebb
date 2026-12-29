import assert from "node:assert/strict";
import { test } from "node:test";
import { asOf, check, checkRange, createEbb } from "../../src/index.js";

const answer = (purl: string, version: string) => {
  const { status, reason } = check(purl, version);
  return [status, reason];
};
const unknown = ["no-data", "support-not-stated"];

test("a line with no end date is judged by what the vendor says", () => {
  for (const version of ["9.2.8", "9.4.8"])
    assert.deepEqual(answer("pkg:generic/ghc", version), ["deprecated", undefined]);
  for (const version of ["9.6.7", "9.14.2"]) assert.deepEqual(answer("pkg:generic/ghc", version), ["ok", undefined]);
  for (const version of ["8.10.7", "9.0.2", "9.16.1"]) assert.deepEqual(answer("pkg:generic/ghc", version), unknown);

  assert.deepEqual(answer("pkg:github/julialang/julia", "1.10.4"), ["ok", undefined]);
  assert.deepEqual(answer("pkg:github/julialang/julia", "1.13.0"), ["ok", undefined]);
  assert.deepEqual(answer("pkg:github/julialang/julia", "1.6.7"), ["end-of-life", undefined]);
  for (const version of ["1.9.4", "1.11.0", "1.12.1"]) {
    assert.deepEqual(answer("pkg:github/julialang/julia", version), unknown);
  }
  assert.deepEqual(answer("pkg:generic/r", "4.0.0"), unknown);
  assert.deepEqual(answer("pkg:generic/zig", "0.11.0"), unknown);
  assert.deepEqual(answer("pkg:generic/unreal-engine", "4.27"), unknown);
  assert.deepEqual(answer("pkg:chocolatey/unity", "2020.3.48f1"), ["unsupported", undefined]);
  for (const version of ["2022.3.62f1", "6000.4.0f1"])
    assert.deepEqual(answer("pkg:chocolatey/unity", version), unknown);
});

test("WordPress and Magento Open Source lines", () => {
  const core = "pkg:github/wordpress/wordpress-develop";
  for (const version of ["4.7.0", "6.9.12", "7.1.5"])
    assert.deepEqual(answer(core, version), ["unsupported", undefined]);
  assert.deepEqual(answer(core, "7.2.0"), ["ok", undefined]);
  assert.deepEqual(answer(core, "7.3.0"), unknown);
  for (const purl of ["pkg:composer/magento/product-community-edition", "pkg:github/magento/magento2"]) {
    assert.deepEqual(answer(purl, "2.4.7"), unknown);
  }
  assert.deepEqual(answer("pkg:github/magento/magento2", "2.3.7"), ["unsupported", undefined]);
});

test("the answer cites the page the statement was read from", () => {
  const result = check("pkg:generic/zig", "0.11.0");
  assert.deepEqual(result.supportStatement, { url: "https://ziglang.org/download/", accessedAt: "2026-12-29" });
  assert.equal(result.coverage, "none");
});

test("every check path reads the statement", () => {
  const scoped = createEbb({ ecosystems: ["haskell", "infrastructure"] });
  assert.equal(scoped.check("pkg:generic/ghc", "9.0.2").reason, "support-not-stated");
  assert.equal(scoped.check("pkg:generic/r", "4.0.0").reason, "support-not-stated");
  assert.equal(asOf("2026-12-29").check("pkg:generic/ghc", "9.0.2").reason, "support-not-stated");
  // The statement was not read yet on this day.
  assert.equal(asOf("2026-01-01").check("pkg:generic/ghc", "9.0.2").supportStatement, undefined);
});

test("a range is unaffected only when the named lines cover it", () => {
  assert.equal(checkRange("pkg:generic/ghc", "vers:semver/>=9.6.0|<9.8.0").status, "unaffected");
  assert.equal(checkRange("pkg:generic/ghc", "vers:semver/>=9.0.0|<9.1.0").status, "no-data");
  assert.equal(checkRange("pkg:generic/ghc", "vers:semver/>=9.4.0|<9.5.0").status, "affected");
});
