import assert from "node:assert/strict";
import { resolve } from "node:path";
import { test } from "node:test";
import { createCanonicalAliases } from "../../src/purl-alias-data.js";
import { parsePurl } from "../../src/purl.js";
import { canonicalByLegacy, canonicalIdentityRule, rewritePurl } from "../../tools/importers/canonical.js";
import { nodejsScheduleImporter } from "../../tools/importers/nodejs.js";
import { pythonReleaseCycleImporter } from "../../tools/importers/python.js";
import { execute, runImporter } from "../../tools/importers/run.js";
import type { Importer, ImporterContext } from "../../tools/importers/types.js";

const source = { title: "Release schedule", url: "https://example.com/releases", accessedAt: "2026-01-01" };

// Deno has no importer yet, so a fixture importer stands in for the shape one would draft.
const denoFixture: Importer = {
  id: "deno-fixture",
  ecosystem: "deno",
  description: "Fixture",
  sources: [source],
  async import() {
    return {
      notes: ["fixture"],
      rules: [
        {
          id: "deno.runtime.eol-fixture",
          ecosystem: "deno",
          purl: "pkg:generic/deno",
          vers: "vers:semver/>=1.0.0|<2.0.0",
          event: "end-of-life",
          title: "Deno 1 is end-of-life",
          summary: "Deno 1 no longer receives fixes.",
          severity: "high",
          deadline: "2025-01-01",
          sources: [source],
          replacements: [{ purl: "pkg:generic/nodejs@22", name: "Node.js 22", kind: "alternative" }],
        },
      ],
    };
  },
};

test("maps every accepted legacy identity to a registered canonical PURL", () => {
  const map = canonicalByLegacy();
  assert.equal(map.get("pkg:generic/deno"), "pkg:github/denoland/deno");
  assert.equal(map.get("pkg:generic/nodejs"), "pkg:github/nodejs/node");
  assert.equal(map.get("pkg:generic/python"), "pkg:github/python/cpython");
  for (const [canonical, legacy] of createCanonicalAliases()) {
    if (parsePurl(canonical).type === "generic") assert.ok(!map.has(legacy));
    else assert.equal(map.get(legacy), canonical);
  }
});

test("rewrites a legacy PURL and keeps its version and qualifiers", () => {
  assert.equal(rewritePurl("pkg:generic/nodejs@22.1.0"), "pkg:github/nodejs/node@22.1.0");
  assert.equal(rewritePurl("pkg:generic/ruby"), "pkg:github/ruby/ruby");
  assert.equal(rewritePurl("pkg:generic/alpine"), "pkg:generic/alpine");
  assert.equal(rewritePurl("pkg:npm/left-pad"), "pkg:npm/left-pad");
  const unchanged = { purl: "pkg:npm/left-pad" };
  assert.equal(canonicalIdentityRule(unchanged), unchanged);
});

test("fixture drafts for Deno, Node.js and Python carry canonical identities", async () => {
  const context: ImporterContext = { now: new Date("2026-10-15"), fetchText: async () => "" };
  const deno = (await runImporter(denoFixture, context)).rules;
  assert.deepEqual(
    deno.map(({ purl }) => purl),
    ["pkg:github/denoland/deno"],
  );
  assert.deepEqual(
    deno[0]!.replacements?.map(({ purl }) => purl),
    ["pkg:github/nodejs/node@22"],
  );

  const node = await execute(nodejsScheduleImporter, {
    replay: resolve("tests/importers/recordings/nodejs-schedule.json"),
  });
  assert.ok(node.rules.length > 0);
  assert.ok(node.rules.every(({ purl }) => purl === "pkg:github/nodejs/node"));

  const python = await execute(pythonReleaseCycleImporter, {
    replay: resolve("tests/importers/recordings/python-release-cycle.json"),
  });
  assert.ok(python.rules.length > 0);
  assert.ok(python.rules.every(({ purl }) => purl === "pkg:github/python/cpython"));
});
