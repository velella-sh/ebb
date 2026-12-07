import assert from "node:assert/strict";
import { copyFile, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import {
  CONFIDENCE_COUNTS_END,
  CONFIDENCE_COUNTS_START,
  generateDataBadges,
  renderStatusCountsTable,
  STATUS_COUNTS_END,
  STATUS_COUNTS_START,
  updateConfidenceDoc,
  updateFreshnessDoc,
} from "../tools/badges.js";

async function workspace() {
  const dir = await mkdtemp(join(tmpdir(), "ebb-badges-cov-"));
  const registryDir = join(dir, "registry");
  await (await import("node:fs/promises")).mkdir(registryDir);
  await copyFile("registry/npm.json", join(registryDir, "npm.json"));
  await writeFile(join(registryDir, "broken.json"), "{not json");
  await writeFile(join(registryDir, "other.json"), JSON.stringify({ hello: "world" }));
  return { dir, registryDir };
}

test("badges use a verification report and ignore non-registry json", async () => {
  const { dir, registryDir } = await workspace();
  try {
    const report = join(dir, "report.json");
    await writeFile(
      report,
      JSON.stringify({
        ok: 7,
        "archived-only": [1],
        changed: [1, 2],
        "date-changed": [1],
        "date-missing": [1],
        unreachable: [1],
        blocked: [1],
        unrecorded: [1, 2, 3],
        stale: [1, 2],
      }),
    );
    const result = await generateDataBadges(
      registryDir,
      join(dir, "out"),
      "2026-12-01",
      join(dir, "nope.md"),
      report,
      join(dir, "nope2.md"),
    );
    assert.equal(result.verifiedSources, 7);
    assert.equal(result.fileCount, 3);
    assert.equal(result.statusCounts.changed, 2);
    assert.equal(result.statusCounts.unrecorded, 3);
    assert.equal(result.statusCounts.stale, 2);
    const badge = JSON.parse(await readFile(join(dir, "out", "sources-verified.json"), "utf8"));
    assert.equal(badge.message, "7");

    await writeFile(report, JSON.stringify({}));
    const sparse = await generateDataBadges(
      registryDir,
      join(dir, "out"),
      "2026-12-01",
      join(dir, "n.md"),
      report,
      join(dir, "n2.md"),
    );
    assert.equal(sparse.verifiedSources, 0);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("badges fall back to the sources lock when the report is unreadable", async () => {
  const { dir, registryDir } = await workspace();
  try {
    await writeFile(
      join(registryDir, "sources.lock.json"),
      JSON.stringify({
        sources: {
          "https://a.test/": { status: "ok" },
          "https://b.test/": {},
          "https://c.test/": { status: "blocked" },
        },
      }),
    );
    const result = await generateDataBadges(
      registryDir,
      join(dir, "out"),
      "2026-12-01",
      join(dir, "n.md"),
      join(dir, "missing-report.json"),
      join(dir, "n2.md"),
    );
    assert.equal(result.verifiedSources, 2);
    assert.equal(result.statusCounts.blocked, 1);
    assert.ok((result.statusCounts.unrecorded ?? 0) > 0);
    assert.equal(result.fileCount, 3);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("badges tolerate a missing sources lock", async () => {
  const { dir, registryDir } = await workspace();
  try {
    const result = await generateDataBadges(
      registryDir,
      join(dir, "out"),
      "2026-12-01",
      join(dir, "n.md"),
      undefined,
      join(dir, "n2.md"),
    );
    assert.equal(result.verifiedSources, 0);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("doc updaters leave docs without markers untouched and render counts", async () => {
  const dir = await mkdtemp(join(tmpdir(), "ebb-badges-docs-"));
  try {
    const plain = join(dir, "plain.md");
    await writeFile(plain, "# no markers\n");
    assert.equal(await updateFreshnessDoc(plain, {}), false);
    assert.equal(await updateConfidenceDoc(plain, []), false);
    assert.equal(await updateFreshnessDoc(join(dir, "missing.md"), {}), false);

    const inverted = join(dir, "inverted.md");
    await writeFile(
      inverted,
      `${STATUS_COUNTS_END}\n${STATUS_COUNTS_START}\n${CONFIDENCE_COUNTS_END}\n${CONFIDENCE_COUNTS_START}\n`,
    );
    assert.equal(await updateFreshnessDoc(inverted, {}), false);
    assert.equal(await updateConfidenceDoc(inverted, []), false);

    const doc = join(dir, "doc.md");
    await writeFile(doc, `${STATUS_COUNTS_START}\nx\n${STATUS_COUNTS_END}\n`);
    assert.equal(await updateFreshnessDoc(doc, { ok: 3 }), true);
    assert.match(await readFile(doc, "utf8"), /\| `ok` \| 3 \|/);
    assert.match(renderStatusCountsTable({}), /\| `stale` \| 0 \|/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
