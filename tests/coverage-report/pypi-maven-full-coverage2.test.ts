import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { cp, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { test } from "node:test";
import { COVERAGE_PATH, fullCoverage } from "../../tools/coverage/pypi-maven-full.js";

const script = resolve("dist/tools/coverage/pypi-maven-full.js");
const repoRoot = resolve(".");

test("the full PyPI and Maven coverage is derived from the pinned observations in the repository", async () => {
  const coverage = await fullCoverage();
  const stored = JSON.parse(await readFile(COVERAGE_PATH, "utf8")) as typeof coverage;
  assert.equal(coverage.pypi.sha256, stored.pypi.sha256);
  assert.equal(coverage.maven.sha256, stored.maven.sha256);
  assert.deepEqual(coverage.pypi.depths.map(({ depth }) => depth).slice(0, 2), [5_000, 10_000]);
  assert.equal(coverage.pypi.depths.at(-1)?.depth, coverage.pypi.selectedDepth);
  for (const entry of coverage.pypi.depths) {
    assert.ok(entry.checked >= 5_000);
    assert.equal(entry.weeklyRequestsBeforeClosure, entry.depth * 3);
    assert.equal(entry.estimatedMinutesAtFourRequestsPerSecond, Math.ceil((entry.depth * 3) / 240));
    assert.ok(entry.estimatedRegistryFlags >= 0);
  }
  assert.ok(coverage.pypi.fullAudit.dependencyCandidates > 0);
  assert.equal(coverage.maven.checked, coverage.maven.selectedDepth);
  assert.equal(coverage.maven.workflowObservation.observed, coverage.maven.checked);
  assert.equal(coverage.maven.sourceUrls.length, 2);
  for (const relocation of coverage.maven.relocations) {
    assert.ok(["verified", "previously-reviewed", "uncovered"].includes(relocation.outcome));
  }
  const verified = coverage.maven.relocations.filter(({ outcome }) => outcome === "verified");
  for (const verifiedRelocation of verified) {
    assert.ok(coverage.packedChecks.some(({ id }) => id === verifiedRelocation.id));
  }
  assert.deepEqual(coverage.packedChecks, stored.packedChecks);
});

test("coverage observations that do not match their candidate pins are refused", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "ebb-pypi-maven-full-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  await Promise.all([
    cp(join(repoRoot, "registry"), join(root, "registry"), { recursive: true }),
    cp(join(repoRoot, "metrics"), join(root, "metrics"), { recursive: true }),
    cp(join(repoRoot, "tools/importers"), join(root, "tools/importers"), { recursive: true }),
  ]);
  const inputPath = join(root, "metrics/coverage/pypi-maven-full-observations.json");
  const input = JSON.parse(await readFile(inputPath, "utf8")) as { maven: { checked: number } };
  input.maven.checked += 1;
  await writeFile(inputPath, JSON.stringify(input));
  const result = spawnSync(process.execPath, [script], { cwd: root, encoding: "utf8" });
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /Coverage observations do not match their candidate pins/u);
});

test("running the script rewrites the coverage file from the observations", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "ebb-pypi-maven-full-run-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  await Promise.all([
    cp(join(repoRoot, "registry"), join(root, "registry"), { recursive: true }),
    cp(join(repoRoot, "metrics"), join(root, "metrics"), { recursive: true }),
    cp(join(repoRoot, "tools/importers"), join(root, "tools/importers"), { recursive: true }),
  ]);
  const target = join(root, COVERAGE_PATH);
  await writeFile(target, "{}");
  const result = spawnSync(process.execPath, [script], { cwd: root, encoding: "utf8" });
  assert.equal(result.status, 0, result.stderr);
  const rewritten = JSON.parse(await readFile(target, "utf8")) as { pypi: { sha256: string }; maven: unknown };
  const stored = JSON.parse(await readFile(join(repoRoot, COVERAGE_PATH), "utf8")) as typeof rewritten;
  assert.equal(rewritten.pypi.sha256, stored.pypi.sha256);
  assert.ok(rewritten.maven);
});
