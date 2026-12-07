import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";

import { asOf, check, checkAll, createEbb } from "../../src/index.js";
import { createJsonLoader } from "../../src/data/loader.js";
import { clearLoadedEcosystems, setDataLoader, setNodeLoaderProvider } from "../../src/data/load.js";
import { getActiveDataSync } from "../../src/data-source.js";

const shaMap = JSON.parse(await readFile("registry/github-actions-shas.json", "utf8")) as {
  actions: Record<string, Record<string, string>>;
};

function findSha(action: string, prefix: string): string {
  const hit = Object.entries(shaMap.actions[action] ?? {}).find(([, tag]) => tag.startsWith(prefix));
  assert.ok(hit, `${action} is missing a ${prefix} pin`);
  return hit[0];
}

test("check resolves mapped GitHub Action commit SHAs offline and preserves original version", () => {
  const checkoutV6 = "de0fac2e4500dabe0009e67214ff5f5447ce83dd";
  const okResult = check(`pkg:github/actions/checkout@${checkoutV6}`);
  assert.equal(okResult.status, "ok");
  assert.equal(okResult.version, checkoutV6);

  const aiV1 = findSha("actions/ai-inference", "v1.");
  const unsupported = check("pkg:github/actions/ai-inference", aiV1);
  assert.equal(unsupported.status, "unsupported");
  assert.equal(unsupported.version, aiV1);
  assert.ok(unsupported.matches.length > 0);
});

test("asOf and createEbb resolve mapped GitHub Action commit SHAs", () => {
  const aiV1 = findSha("actions/ai-inference", "v1.");
  const asOfResult = asOf("2026-12-01").check("pkg:github/actions/ai-inference", aiV1);
  assert.equal(asOfResult.status, "unsupported");
  assert.equal(asOfResult.version, aiV1);

  const client = createEbb({ ecosystems: ["github-actions"] });
  const clientResult = client.check("pkg:github/actions/ai-inference", aiV1);
  assert.equal(clientResult.status, "unsupported");
  assert.equal(clientResult.version, aiV1);
});

test("unmapped commit SHAs and malformed semver throw invalid-version and are never marked supported", () => {
  const unmappedSha = "0".repeat(40);
  assert.throws(() => check("pkg:github/actions/checkout", unmappedSha), { code: "invalid-version" });
  assert.throws(() => check("pkg:github/unknown-owner/unknown-action", unmappedSha), { code: "invalid-version" });
  assert.throws(() => check("pkg:github/actions/checkout", "not-a-version"), { code: "invalid-version" });

  const batch = checkAll([
    { purl: "pkg:github/actions/checkout", version: "de0fac2e4500dabe0009e67214ff5f5447ce83dd" },
    { purl: "pkg:github/actions/checkout", version: unmappedSha },
  ]);
  assert.equal(batch.results[0]?.status, "ok");
  assert.equal(batch.results[1]?.status, "error");
  if (batch.results[1]?.status === "error") {
    assert.equal(batch.results[1].code, "invalid-version");
  }
  assert.equal(batch.summary.byStatus.ok, 1);
  assert.equal(batch.summary.errors, 1);
});

test("missing SHA map falls back to invalid-version without crashing", async (t) => {
  const ghActions = JSON.parse(await readFile("registry/github-actions.json", "utf8")) as unknown;
  t.after(() => {
    clearLoadedEcosystems();
    setNodeLoaderProvider(getActiveDataSync);
  });
  setDataLoader({
    ...createJsonLoader({ "github-actions": ghActions }),
    registryOwners: () => ["github-actions"],
  });
  assert.throws(() => check("pkg:github/actions/checkout", "de0fac2e4500dabe0009e67214ff5f5447ce83dd"), {
    code: "invalid-version",
  });
});
