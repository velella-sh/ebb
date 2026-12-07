import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, mock, test } from "node:test";
import type { RegistryV2, RegistryV2Rule } from "../src/registry.js";
import { backfillArchiveUrls, main } from "../tools/archive-sources.js";

const source = { title: "Support policy", url: "https://example.com/policy", accessedAt: "2026-11-07" };
const capture = { archiveUrl: `https://web.archive.org/web/20261001130522/${source.url}`, archivedAt: "2026-10-01" };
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
      rules: [{ ...archived, provenance: { ...rule.provenance, reviewer: "pending-review" } }],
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
