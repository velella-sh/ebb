import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, afterEach, mock, describe } from "node:test";
import { type RegistryV2, type RegistryV2Rule } from "../src/registry.js";
import {
  archiveSource,
  backfillArchiveUrls,
  calculateArchiveCoverage,
  formatArchiveCoverageMarkdown,
  main,
} from "../tools/sources/archive-sources.js";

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
    const pending = { ...rule, provenance: { ...rule.provenance, reviewer: "ebb-importer" } };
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

describe("archive sources scenarios", () => {
  const originalCwd = process.cwd();

  afterEach(() => {
    process.chdir(originalCwd);
    mock.restoreAll();
  });

  async function workspace(rules: RegistryV2Rule[]): Promise<string> {
    const root = await mkdtemp(join(tmpdir(), "ebb-archive-main-"));
    await mkdir(join(root, "registry"));
    const registry: RegistryV2 = { schemaVersion: "ebb.registry.v2", ecosystem: "npm", rules };
    await writeFile(join(root, "registry", "npm.json"), JSON.stringify(registry));
    await writeFile(
      join(root, "registry", "sources.lock.json"),
      JSON.stringify({ schemaVersion: "ebb.source-lock.v1", sources: {} }),
    );
    return root;
  }

  const archived: RegistryV2Rule = { ...rule, sources: [{ ...source, ...capture }] };

  function captureLog(): string[] {
    const lines: string[] = [];
    mock.method(console, "log", (...args: unknown[]) => {
      lines.push(args.join(" "));
    });
    return lines;
  }

  test("backfill reports failures, stops on rate limits and honours dry runs", async () => {
    const other = { ...source, url: "https://example.com/other" };
    const root = await workspace([{ ...rule, sources: [source, other] }]);
    try {
      const path = join(root, "registry", "npm.json");
      const before = await readFile(path, "utf8");
      await assert.rejects(backfillArchiveUrls({ root, source: "https://example.com/missing" }), /No pending registry/);

      const calls: string[] = [];
      const result = await backfillArchiveUrls({
        root,
        dryRun: true,
        verify: async (url) => {
          calls.push(url);
          if (url === source.url) throw new Error("Wayback HTTP 429");
          return { kind: "none" };
        },
      });
      assert.deepEqual(calls, [source.url]);
      assert.deepEqual(result.failures, { [source.url]: "Wayback HTTP 429" });

      const generic = await backfillArchiveUrls({
        root,
        offset: 1,
        maxSources: 2,
        verify: async (url) => {
          if (url === source.url) throw new Error("boom");
          return { kind: "none" };
        },
      });
      assert.equal(generic.failures[source.url], "boom");
      assert.equal(generic.failures[other.url], "No verified Wayback capture.");
      assert.equal(await readFile(path, "utf8"), before);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  test("main prints coverage for incomplete registries and writes the report", async () => {
    const root = await workspace([rule]);
    try {
      process.chdir(root);
      const lines = captureLog();
      const out = join(root, "report.json");
      assert.equal(await main(["--out", out]), 1);
      assert.match(lines[0]!, /Archive coverage 0\/1 source rows \(0%\)/);
      assert.deepEqual(JSON.parse(await readFile(out, "utf8")).unarchived, [source.url]);
      assert.equal(await main(["--markdown"]), 1);
      assert.match(lines.at(-1)!, /# Evidence Source Archive Coverage Report/);
    } finally {
      process.chdir(originalCwd);
      await rm(root, { recursive: true, force: true });
    }
  });

  test("main runs a backfill with every option when nothing is pending", async () => {
    const root = await workspace([archived]);
    try {
      process.chdir(root);
      const lines = captureLog();
      const code = await main([
        "--backfill",
        "--dry-run",
        "--submit",
        "--offset",
        "0",
        "--max-sources",
        "1",
        "--max-requests",
        "5",
        "--requests-per-minute",
        "30",
        "--progress",
        join(root, "progress.json"),
      ]);
      assert.equal(code, 0);
      assert.match(lines.join("\n"), /Updated 0 registries and 0 lock entries\./);
    } finally {
      process.chdir(originalCwd);
      await rm(root, { recursive: true, force: true });
    }
  });

  test("main rejects invalid numbers and a draft without backfill", async () => {
    await assert.rejects(main(["--offset=-1"]), /Invalid offset/);
    await assert.rejects(main(["--max-sources", "0"]), /Invalid max-sources/);
    await assert.rejects(main(["--requests-per-minute", "x"]), /Invalid requests-per-minute/);
    await assert.rejects(main(["--max-requests", "0"]), /Invalid max-requests/);
    await assert.rejects(main(["--draft", "drafts.json"]), /--draft requires --backfill/);
  });

  test("main backfills a draft file and names it in the summary", async () => {
    const root = await workspace([archived]);
    try {
      process.chdir(root);
      const lines = captureLog();
      const draft = {
        importer: "demo",
        ecosystem: "npm",
        observedAt: "2026-11-07",
        rules: [{ ...archived, provenance: { ...rule.provenance, reviewer: "ebb-importer" } }],
        notes: [],
      };
      await writeFile(join(root, "drafts.json"), JSON.stringify(draft));
      assert.equal(await main(["--backfill", "--draft", "drafts.json", "--dry-run"]), 0);
      assert.match(lines.join("\n"), /Updated 0 draft files/);
    } finally {
      process.chdir(originalCwd);
      await rm(root, { recursive: true, force: true });
    }
  });
});
