import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { cp, mkdir, mkdtemp, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { test } from "node:test";
import { validateRegistryV2 } from "../../src/registry.js";
import { diffDrafts } from "../../tools/importers/diff.js";
import type { DraftRegistry } from "../../tools/importers/types.js";
import { detectAnomalies, sourceHash } from "../../tools/safety/anomaly.js";

test("publisher spikes and lifecycle shifts trigger quarantine independently of draft order", async () => {
  const registry = validateRegistryV2(await readFile("registry/npm.json", "utf8"));
  const seed = registry.rules.find(({ id }) => id === "npm.package.request.deprecated");
  assert.ok(seed);
  const rules = Array.from({ length: 6 }, (_, index) => ({
    ...seed,
    id: `npm.fixture.package-${index}`,
    purl: `pkg:npm/%40example/package-${index}`,
  }));
  const draft: DraftRegistry = {
    importer: "fixture",
    ecosystem: "npm",
    observedAt: "2026-12-08",
    rules,
    notes: [],
    observedPurls: rules.map(({ purl }) => purl),
  };
  const empty = { ...registry, rules: [] };
  const diff = diffDrafts(draft, empty);
  assert.deepEqual(detectAnomalies(draft, diff, []), [
    "event share shifted: deprecated",
    "publisher spike: %40example",
  ]);
  assert.deepEqual(detectAnomalies(draft, diffDrafts(draft, { ...registry, rules }), rules), []);
  assert.deepEqual(detectAnomalies(undefined, undefined, rules), ["empty or failed source"]);
  const endpoint = "https://example.test/fixture";
  assert.equal(
    sourceHash(draft, endpoint),
    sourceHash(
      {
        ...draft,
        rules: [...rules].reverse(),
        observedPurls: [...draft.observedPurls!].reverse(),
      },
      endpoint,
    ),
  );
  assert.notEqual(sourceHash(draft, endpoint), sourceHash(draft, endpoint + "/previous"));
});

test("the safety summary CLI counts commit trailers and publishes the offline accuracy comparison", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "ebb-safety-summary-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const asOf = "2026-12-08T12:00:00.000Z";
  const env = { ...process.env, GIT_AUTHOR_DATE: asOf, GIT_COMMITTER_DATE: asOf };
  const git = (...args: string[]) => execFileSync("git", args, { cwd: dir, env, encoding: "utf8" }).trim();
  const cli = (script: string, args: string[], summaryPath?: string) =>
    spawnSync(process.execPath, [resolve(`dist/tools/safety/${script}.js`), ...args], {
      cwd: dir,
      encoding: "utf8",
      env: {
        ...env,
        NODE_OPTIONS: [process.env.NODE_OPTIONS, "--preserve-symlinks-main"].filter(Boolean).join(" "),
        GITHUB_STEP_SUMMARY: summaryPath ?? "",
      },
    });
  await Promise.all([
    cp("metrics/accuracy", join(dir, "metrics/accuracy"), { recursive: true }),
    mkdir(join(dir, "metrics/safety"), { recursive: true }),
    mkdir(join(dir, "tools/importers"), { recursive: true }),
    mkdir(join(dir, "tools/coverage"), { recursive: true }),
    mkdir(join(dir, "docs")),
    symlink(resolve("dist"), join(dir, "dist"), "dir"),
    symlink(resolve("registry"), join(dir, "registry"), "dir"),
  ]);
  await Promise.all([
    symlink(resolve("tools/accuracy"), join(dir, "tools/accuracy"), "dir"),
    symlink(resolve("tools/coverage/expected"), join(dir, "tools/coverage/expected"), "dir"),
    writeFile(join(dir, "metrics/safety/quarantine.json"), JSON.stringify({ events: [{ at: asOf, event: "held" }] })),
    writeFile(join(dir, "tools/importers/switches.json"), JSON.stringify({ fixture: { status: "off" } })),
    writeFile(
      join(dir, "docs/accuracy.md"),
      "# Accuracy\n\n<!-- safety-results:start -->\n<!-- safety-results:end -->\n",
    ),
  ]);
  git("init", "--quiet");
  git("config", "user.email", "fixture@example.test");
  git("config", "user.name", "Fixture");
  git("add", "metrics", "tools/importers", "docs");
  git("commit", "--quiet", "-m", "Record baseline");
  const baseline = git("rev-parse", "HEAD");
  git("update-ref", "refs/remotes/origin/safety/state/fixture", baseline);
  git(
    "commit",
    "--quiet",
    "--allow-empty",
    "-m",
    "Record outcomes",
    "-m",
    `Ebb-Auto-Merged-Rules: 2\nEbb-Data-Rollback: ${baseline}`,
  );

  const notes = cli("summary", ["notes", baseline]);
  assert.equal(notes.status, 0, notes.stderr);
  assert.match(notes.stdout, /Auto-merged rules: 2\n- Rollbacks: 1\n- Quarantines: 1/u);
  const built = cli("summary", ["build", asOf]);
  assert.equal(built.status, 0, built.stderr);
  const report = JSON.parse(await readFile(join(dir, "metrics/safety/summary.json"), "utf8"));
  assert.equal(report.autoMergedRules, 2);
  assert.equal(report.importersOff, 1);
  assert.ok(report.candidateAgreements > 0);
  assert.match(await readFile(join(dir, "docs/accuracy.md"), "utf8"), /Importers switched off: 1/u);

  const step = join(dir, "step-summary.md");
  const accuracy = cli("accuracy", ["HEAD"], step);
  assert.equal(accuracy.status, 0, accuracy.stderr);
  assert.match(await readFile(step, "utf8"), /Accuracy benchmark/u);

  const raw = await readFile(join(dir, "metrics/safety/summary.json"), "utf8");
  const page = await readFile(join(dir, "docs/accuracy.md"), "utf8");
  const html = page
    .split("\n")
    .filter((line) => line.startsWith("- "))
    .map((line) => `<li>${line.slice(2)}</li>`)
    .join("");
  const preload = `
globalThis.fetch = async (url) => {
  if (url.href === "https://velella.sh/ebb/accuracy/") return new Response(${JSON.stringify(html)});
  if (url.href === "https://velella.sh/ebb/accuracy/safety.json") return new Response(${JSON.stringify(raw)});
  throw new Error("Unexpected request");
};`;
  const verified = spawnSync(
    process.execPath,
    [
      "--import",
      `data:text/javascript,${encodeURIComponent(preload)}`,
      resolve("dist/tools/safety/summary.js"),
      "public",
      createHash("sha256").update(raw).digest("hex"),
    ],
    { encoding: "utf8" },
  );
  assert.equal(verified.status, 0, verified.stderr);
  assert.match(verified.stdout, /matches the published safety summary/u);
});

test("the canary CLI replays pinned cases and conformance vectors from an identical base", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "ebb-canary-output-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const summaryPath = join(dir, "step-summary.md");
  const result = spawnSync(process.execPath, ["dist/tools/safety/canary.js", "HEAD", "2026-12-08"], {
    encoding: "utf8",
    env: { ...process.env, GITHUB_STEP_SUMMARY: summaryPath },
  });
  assert.equal(result.status, 0, result.stderr || result.stdout);
  const summary = await readFile(summaryPath, "utf8");
  assert.match(summary, /case files and \d+ pinned scan findings/u);
  assert.match(summary, /"cases": \[\],\n  "repoScan": \[\]/u);
});
