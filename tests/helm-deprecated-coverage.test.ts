import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import {
  type HelmEvidence,
  helmChartPurl,
  helmDeprecatedImporter,
  readHelmIndex,
  selectedHelmImporter,
} from "../tools/importers/helm-deprecated.js";

const script = join(process.cwd(), "dist", "tools", "importers", "helm-deprecated.js");
const ctx = { now: new Date("2026-12-07T00:00:00Z"), fetchText: async () => "" };

const newest = { version: "2.0.0", deprecated: true, created: "2026-01-01T00:00:00Z" };

const evidence: HelmEvidence = {
  selectionDate: "2026-12-01",
  indexes: [{ repository: "acme", url: "https://acme.test/index.yaml", sha256: "x" }],
  observations: [
    { repository: "acme", name: "all", newest, affected: "all", successor: "next", reason: "r1" },
    {
      repository: "acme",
      name: "some",
      newest: { ...newest, deprecated: false },
      affected: ["1.0.0", "1.10.0", "1.2.0"],
    },
    { repository: "acme", name: "none", reason: "No data" },
    { repository: "unknown", name: "orphan", newest, affected: "all" },
  ],
};

test("importer turns observations into rules and notes from static evidence", async () => {
  const importer = helmDeprecatedImporter(evidence);
  assert.equal(importer.sources.length, 1);
  const { rules, notes } = await importer.import(ctx);
  assert.equal(rules.length, 2);
  assert.deepEqual(notes, ["acme/all: r1", "acme/none: No data"]);
  const all = rules.find((r) => r.id.endsWith(".all.deprecated"));
  assert.equal(all?.vers, "vers:semver/*");
  assert.match(all?.title ?? "", /is deprecated/);
  assert.equal(all?.replacements?.[0]?.purl, helmChartPurl("acme", "next"));
  const some = rules.find((r) => r.id.endsWith(".some.deprecated"));
  assert.equal(some?.vers, "vers:semver/1.0.0|1.2.0|1.10.0");
  assert.match(some?.title ?? "", /has deprecated versions/);
  assert.equal(some?.replacements, undefined);
});

test("importer with a function input lists approved publisher indexes", async () => {
  const importer = helmDeprecatedImporter(async () => evidence);
  assert.ok(importer.sources.length > 5);
  assert.ok(importer.sources.every((s) => s.url.endsWith("index.yaml")));
  assert.ok(importer.sources.some((s) => s.url === "https://repo.broadcom.com/bitnami-files/index.yaml"));
  const { rules } = await importer.import(ctx);
  assert.equal(rules.length, 2);
});

test("selected importer reports unreachable publishers as notes", async () => {
  const { rules, notes } = await selectedHelmImporter.import({
    now: ctx.now,
    fetchText: async () => {
      throw new Error("offline in test");
    },
  });
  assert.equal(rules.length, 0);
  assert.ok(notes.length > 0);
  assert.ok(
    notes.some((n) => n.includes("could not be inspected") || n.includes("awaits verification") || n.includes("OCI")),
  );
});

test("readHelmIndex rejects a missing entries map and flags ambiguous charts", () => {
  assert.throws(() => readHelmIndex("r", ["a"], "foo: 1"), /Missing entries/);
  assert.throws(() => readHelmIndex("r", ["a"], "entries: [1]"), /Missing entries/);
});

test("cli builds evidence from recorded publisher indexes", async () => {
  const dir = await mkdtemp(join(tmpdir(), "ebb-helm-cli-"));
  try {
    const indexes = join(dir, "indexes");
    await mkdir(indexes);
    await writeFile(
      join(indexes, "acme.yaml"),
      [
        "entries:",
        "  old:",
        "    - version: 1.0.0",
        '      created: "2026-01-01T00:00:00Z"',
        "      deprecated: true",
        "      description: use acme/new instead",
        "  new:",
        "    - version: 1.0.0",
        '      created: "2026-01-01T00:00:00Z"',
      ].join("\n"),
    );
    await writeFile(join(indexes, "ignored.txt"), "x");
    const selection = join(dir, "selection.json");
    await writeFile(
      selection,
      JSON.stringify({
        checkedAt: "2026-12-01",
        repositories: { acme: "https://acme.test/charts" },
        charts: [["acme", "old", 5]],
      }),
    );
    const out = join(dir, "evidence.json");
    const ok = spawnSync(process.execPath, [script, selection, indexes, out], { encoding: "utf8" });
    assert.equal(ok.status, 0, ok.stderr);
    const report = JSON.parse(await readFile(out, "utf8"));
    assert.equal(report.indexes[0].repository, "acme");
    assert.equal(report.observations[0].affected, "all");
    assert.equal(report.observations[0].successor, "new");

    const missing = spawnSync(process.execPath, [script], { encoding: "utf8" });
    assert.notEqual(missing.status, 0);
    assert.match(missing.stderr, /Usage: helm-deprecated/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
