import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { check } from "../../src/check.js";
import { rulesIndex } from "../../src/check-core.js";
import { configureActiveData, getActiveDataSync, reviewedThrough } from "../../src/data-source.js";
import { BUNDLED_ECOSYSTEMS } from "../../src/data/ecosystems.js";
import { isEcosystemLoaded, ruleEcosystems } from "../../src/data/load.js";
import { registeredRuleAlias } from "../../src/purl-alias.js";
import { normalizePurl, purlIdentity } from "../../src/purl.js";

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

test("single-component results match the complete index in every cold ownership group", () => {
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
    const groups = new Map<string, { purl: string; version: string; result: ReturnType<typeof check> }[]>();
    for (const { purl, version } of cases) {
      const identity = purlIdentity(normalizePurl(purl));
      const scope = [...ruleEcosystems(identity, registeredRuleAlias(identity))].sort().join(",");
      let group = groups.get(scope);
      if (!group) groups.set(scope, (group = []));
      group.push({ purl, version, result: check(purl, version) });
    }
    for (const [scope, group] of groups) {
      // Only cases requesting the same registries share a loader. A prior case cannot fill a missing owner.
      configureActiveData({ pinnedVersion: "bundled" });
      for (const { purl, version, result } of group) {
        assert.deepEqual(check(purl, version), result, `${purl}@${version}`);
        assert.equal(BUNDLED_ECOSYSTEMS.filter(isEcosystemLoaded).join(","), scope);
      }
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
    assert.equal(check("pkg:generic/ebb-unknown-component", "1.0.0").status, "no-data");
    assert.deepEqual(BUNDLED_ECOSYSTEMS.filter(isEcosystemLoaded), BUNDLED_ECOSYSTEMS);
  } finally {
    configureActiveData({});
  }
});
