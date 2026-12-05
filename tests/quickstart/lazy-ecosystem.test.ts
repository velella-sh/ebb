import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { check } from "../../src/check.js";
import { rulesIndex } from "../../src/check-core.js";
import { configureActiveData, getActiveDataSync, reviewedThrough } from "../../src/data-source.js";
import { BUNDLED_ECOSYSTEMS } from "../../src/data/ecosystems.js";
import { isEcosystemLoaded } from "../../src/data/load.js";

const path = (ecosystem: string) => join("registry", ecosystem + ".json");

test("packaged review date is the review maximum of the registries", () => {
  configureActiveData({ pinnedVersion: "bundled" });
  try {
    assert.equal(
      getActiveDataSync().info.reviewedThrough,
      reviewedThrough(
        BUNDLED_ECOSYSTEMS.map(
          (ecosystem) => JSON.parse(readFileSync(path(ecosystem), "utf8")) as Record<string, unknown>,
        ),
      ),
    );
  } finally {
    configureActiveData({});
  }
});

test("cold single-component results match the complete index across every project case", () => {
  const cases = readdirSync("cases")
    .filter((name) => name.endsWith(".json"))
    .flatMap((name) => {
      const fixture = JSON.parse(readFileSync(join("cases", name), "utf8")) as {
        cases: { purl: string; version: string }[];
      };
      return fixture.cases;
    });
  assert.ok(cases.length > 800);
  configureActiveData({ pinnedVersion: "bundled" });
  try {
    rulesIndex();
    const expected = cases.map(({ purl, version }) => check(purl, version));
    for (const [index, { purl, version }] of cases.entries()) {
      configureActiveData({ pinnedVersion: "bundled" });
      assert.deepEqual(check(purl, version), expected[index], `${purl}@${version}`);
    }
  } finally {
    configureActiveData({});
  }
});

test("an exceptional Maven-form PURL reads its Android registry; an unidentified type uses the full set", () => {
  configureActiveData({ pinnedVersion: "bundled" });
  try {
    const result = check("pkg:maven/com.android.billingclient/billing", "5.0.0");
    assert.ok(result.matches.some(({ ruleId }) => ruleId === "android.play-billing.version-5"));
    assert.deepEqual(BUNDLED_ECOSYSTEMS.filter(isEcosystemLoaded), ["android"]);

    configureActiveData({ pinnedVersion: "bundled" });
    assert.equal(check("pkg:generic/ebb-unknown-component", "1.0.0").status, "ok");
    assert.deepEqual(BUNDLED_ECOSYSTEMS.filter(isEcosystemLoaded), BUNDLED_ECOSYSTEMS);
  } finally {
    configureActiveData({});
  }
});
