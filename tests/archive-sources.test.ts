import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import type { RegistryV2, RegistryV2Rule } from "../src/registry.js";
import {
  archiveSource,
  backfillArchiveUrls,
  calculateArchiveCoverage,
  formatArchiveCoverageMarkdown,
} from "../tools/archive-sources.js";

const source = { title: "Support policy", url: "https://example.com/policy", accessedAt: "2026-11-07" };
const capture = { archiveUrl: `https://web.archive.org/web/20261001130522/${source.url}`, archivedAt: "2026-10-01" };
const synthetic = { archiveUrl: capture.archiveUrl.replace("130522", "000000"), archivedAt: "2026-10-01" };
const rule: RegistryV2Rule = {
  id: "npm.package.example.deprecated",
  ecosystem: "npm",
  purl: "pkg:npm/example",
  vers: "vers:npm/<1.0.0",
  event: "deprecated",
  title: "Deprecated example",
  summary: "The maintainer deprecated the old releases.",
  severity: "medium",
  sources: [source],
  provenance: { observedAt: "2026-11-07", reviewedAt: "2026-11-07", reviewer: "test", method: "manual" },
};

test("coverage counts source rows and rejects absent, synthetic, or mismatched dates", () => {
  const sources = [
    source,
    { ...source, ...synthetic },
    { ...source, ...capture, archivedAt: "2026-10-02" },
    { ...source, ...capture },
  ];
  const coverage = calculateArchiveCoverage([{ name: "npm", rules: [{ ...rule, sources }] }]);
  assert.equal(coverage.totalSources, 4);
  assert.equal(coverage.archivedSources, 1);
  assert.equal(coverage.coveragePercentage, 25);
  assert.equal(coverage.targetMet, false);
  assert.deepEqual(coverage.unarchived, [source.url]);
  assert.match(formatArchiveCoverageMarkdown(coverage), /1\/4 source rows \(25%\)/);
  assert.equal(
    calculateArchiveCoverage([{ name: "npm", rules: [{ ...rule, sources: [{ ...source, ...capture }] }] }]).targetMet,
    true,
  );
});

test("a save submission does not supply an archive URL", async () => {
  const result = await archiveSource(`${source.url}#history`, async (input, options) => {
    assert.equal(String(input), `https://web.archive.org/save/${source.url}`);
    assert.equal(options?.redirect, "manual");
    return new Response(null, { status: 302, headers: { Location: capture.archiveUrl } });
  });
  assert.equal(result, undefined);
  await assert.rejects(
    archiveSource(source.url, async () => new Response(null, { status: 403 })),
    /HTTP 403/,
  );
});

test("backfill rewrites only the archive fields and only after the index returns a capture", async () => {
  const root = await mkdtemp(join(tmpdir(), "ebb-archive-backfill-"));
  try {
    const registryDir = join(root, "registry");
    await mkdir(registryDir);
    const registry: RegistryV2 = { schemaVersion: "ebb.registry.v2", ecosystem: "npm", rules: [rule] };
    const registryPath = join(registryDir, "npm.json");
    const raw = JSON.stringify(registry);
    await writeFile(registryPath, raw);
    const lockPath = join(registryDir, "sources.lock.json");
    const lockSource = { finalUrl: source.url, title: null, checkedAt: source.accessedAt, ...synthetic };
    const lock = { schemaVersion: "ebb.source-lock.v1", sources: { [source.url]: lockSource } };
    await writeFile(lockPath, JSON.stringify(lock));
    const skipped = await backfillArchiveUrls({ root, verify: async () => ({ kind: "none" }) });
    assert.equal(skipped.updatedRegistries, 0);
    assert.equal(await readFile(registryPath, "utf8"), raw);
    const result = await backfillArchiveUrls({
      root,
      verify: async () => ({ kind: "nearest", daysAway: 37, timestamp: "20261001130522", ...capture }),
    });
    assert.equal(result.updatedRegistries, 1);
    assert.equal(result.updatedLockEntries, 1);
    assert.equal(result.coverage.targetMet, true);
    assert.equal(result.capturesOver30Days[source.url], 37);
    assert.deepEqual(JSON.parse(await readFile(registryPath, "utf8")), {
      ...registry,
      rules: [{ ...rule, sources: [{ ...source, ...capture }] }],
    });
    assert.deepEqual(JSON.parse(await readFile(lockPath, "utf8")), {
      ...lock,
      sources: { [source.url]: { ...lockSource, ...capture } },
    });
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("backfills archive references on a pending draft without touching a registry", async () => {
  const directory = await mkdtemp(join(tmpdir(), "ebb-archive-draft-"));
  try {
    const draftFile = "drafts.json";
    const path = join(directory, draftFile);
    const pending = { ...rule, provenance: { ...rule.provenance, reviewer: "pending-review" } };
    const draft = {
      importer: "php-2",
      ecosystem: "npm",
      observedAt: source.accessedAt,
      rules: [pending],
      notes: ["Keep this note."],
    };
    await writeFile(path, JSON.stringify(draft));
    const result = await backfillArchiveUrls({
      root: directory,
      draftFile,
      submit: true,
      verify: async (url, day, previous, submit) => {
        assert.equal(url, source.url);
        assert.equal(day, source.accessedAt);
        assert.equal(previous, undefined);
        assert.equal(submit, true);
        return { kind: "nearest", daysAway: 37, timestamp: "20261001130522", ...capture };
      },
    });
    assert.equal(result.updatedRegistries, 1);
    assert.equal(result.updatedLockEntries, 0);
    assert.deepEqual(JSON.parse(await readFile(path, "utf8")), {
      ...draft,
      rules: [{ ...pending, sources: [{ ...source, ...capture }] }],
    });
    await writeFile(path, JSON.stringify({ ...draft, rules: [rule] }));
    await assert.rejects(backfillArchiveUrls({ root: directory, draftFile }), /Expected an unreviewed importer draft/);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
