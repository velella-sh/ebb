import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { npmDeprecationCoverage } from "../tools/coverage/npm-deprecated.js";

const script = join(process.cwd(), "dist", "tools", "coverage", "npm-deprecated.js");

const draft = (importer: string, rules: unknown[], observedAt = "2026-12-01") =>
  ({ importer, ecosystem: "npm", observedAt, rules, notes: [] }) as never;

const registry = [
  {
    id: "npm.package.x.deprecated",
    event: "deprecated",
    purl: "pkg:npm/x",
    vers: "vers:npm/*",
    replacements: [{ purl: "pkg:npm/y" }],
  },
  { id: "npm.package.z.deprecated", event: "deprecated", purl: "pkg:npm/z", vers: "vers:npm/<1.0.0" },
] as never;

const selection = {
  requestedAt: "2026-12-01",
  window: "2026-11-24..2026-11-30",
  packages: [{ name: "x" }, { name: "z" }],
} as never;

test("coverage counts covered deprecations, replacements and major ranges", () => {
  const latest = draft("npm-deprecated", [
    { id: "a", purl: "pkg:npm/x", "x-npm": { package: "X", latest: "2.0.0" } },
    { id: "b", purl: "pkg:npm/z", "x-npm": { package: "z", latest: "2.0.0" } },
    { id: "c", purl: "pkg:npm/other", "x-npm": { package: "other", latest: "1.0.0" } },
  ]);
  const versions = draft("npm-deprecated-versions", [
    { id: "a", purl: "pkg:npm/x", "x-npm": { package: "x", versions: ["1.0.0", "2.0.0"] } },
    { id: "b", purl: "pkg:npm/z", "x-npm": { package: "z", versions: ["0.5.0", "2.0.0"] } },
    { id: "c", purl: "pkg:npm/other", "x-npm": { package: "other", versions: ["1.0.0"] } },
  ]);
  const result = npmDeprecationCoverage(selection, latest, versions, registry);
  assert.equal(result.deprecatedAtLatest, 2);
  assert.equal(result.covered, 1);
  assert.equal(result.percentCovered, 50);
  assert.equal(result.coveredWithStructuredReplacement, 1);
  assert.equal(result.deprecatedMajorRanges, 2);
  assert.equal(result.coveredMajorRanges, 1);
  const empty = npmDeprecationCoverage(selection, draft("npm-deprecated", []), versions, registry);
  assert.equal(empty.percentCovered, null);
});

test("coverage rejects mismatched drafts and malformed observations", () => {
  const ok = draft("npm-deprecated", []);
  const okVersions = draft("npm-deprecated-versions", []);
  assert.throws(() => npmDeprecationCoverage(selection, draft("other", []), okVersions, registry), /same observation/);
  assert.throws(
    () => npmDeprecationCoverage(selection, ok, draft("npm-deprecated-versions", [], "2026-12-02"), registry),
    /same observation/,
  );
  assert.throws(
    () => npmDeprecationCoverage(selection, draft("npm-deprecated", [{ id: "q", "x-npm": {} }]), okVersions, registry),
    /Missing latest observation in q/,
  );
  for (const bad of [{}, { package: "x" }, { package: "x", versions: [] }, { package: "x", versions: [1] }]) {
    assert.throws(
      () =>
        npmDeprecationCoverage(selection, ok, draft("npm-deprecated-versions", [{ id: "v", "x-npm": bad }]), registry),
      /Missing major range observations in v/,
    );
  }
});

test("cli writes a report to --out and to stdout, and rejects missing arguments", async () => {
  const dir = await mkdtemp(join(tmpdir(), "ebb-npm-dep-"));
  try {
    const latest = join(dir, "latest.json");
    const versions = join(dir, "versions.json");
    await writeFile(latest, JSON.stringify(draft("npm-deprecated", [])));
    await writeFile(versions, JSON.stringify(draft("npm-deprecated-versions", [])));
    const packages = Array.from({ length: 5000 }, (_, i) => ({
      name: `pkg${String(i).padStart(4, "0")}`,
      rank: i + 1,
      weeklyDownloads: 10_000 - i,
    }));
    const selectionFile = join(dir, "selection.json");
    await writeFile(
      selectionFile,
      JSON.stringify({
        seedLists: [{ url: `https://raw.githubusercontent.com/o/r/${"a".repeat(40)}/x.csv`, sha256: "b".repeat(64) }],
        seedNames: 6000,
        namesChecked: 7000,
        downloadNames: 6500,
        requestedAt: "2026-12-05",
        window: { start: "2026-11-28", end: "2026-12-04" },
        packages,
      }),
    );
    const out = join(dir, "out.json");
    const written = spawnSync(
      process.execPath,
      [script, "--latest", latest, "--versions", versions, "--selection", selectionFile, "--out", out],
      {
        encoding: "utf8",
      },
    );
    assert.equal(written.status, 0, written.stderr);
    assert.equal(JSON.parse(await readFile(out, "utf8")).deprecatedAtLatest, 0);

    const printed = spawnSync(
      process.execPath,
      [script, "--latest", latest, "--versions", versions, "--selection", selectionFile],
      {
        encoding: "utf8",
      },
    );
    assert.equal(printed.status, 0, printed.stderr);
    assert.equal(JSON.parse(printed.stdout).selected, 5000);

    const failed = spawnSync(process.execPath, [script], { encoding: "utf8" });
    assert.equal(failed.status, 1);
    assert.match(failed.stderr, /Pass --latest FILE and --versions FILE/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
