import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdir, mkdtemp, readFile, rm, copyFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { test } from "node:test";
import { validateRegistryV2 } from "../../src/registry.js";
import type { DraftRegistry } from "../../tools/importers/types.js";
import { cleanBatch, limitFor, policy } from "../../tools/safety/budget.js";
import { changeSignatures } from "../../tools/safety/anomaly.js";
import { planImporter, type SafetyState } from "../../tools/safety/importer.js";

const idle: SafetyState = { version: 1, lastRun: 0, events: [] };

async function seededDrafts(): Promise<{ registry: ReturnType<typeof validateRegistryV2>; drafts: DraftRegistry }> {
  const registry = validateRegistryV2(await readFile("registry/npm.json", "utf8"));
  const rule = registry.rules.find(({ id }) => id === "npm.package.request.deprecated")!;
  return {
    registry,
    drafts: {
      importer: "npm-deprecated",
      ecosystem: "npm",
      observedAt: "2026-12-08",
      rules: [rule],
      notes: [],
      observedPurls: [rule.purl],
    },
  };
}

test("planImporter holds an empty or failed source and never confirms it", async () => {
  const { registry } = await seededDrafts();
  const missing = planImporter(registry, undefined, idle);
  assert.equal(missing.diff, undefined);
  assert.equal(missing.limited, undefined);
  assert.equal(missing.hash, undefined);
  assert.deepEqual(missing.reasons, ["empty or failed source"]);
  assert.deepEqual(missing.decision, { events: ["held"], allow: false });

  // A pending hash from an earlier run is dropped once the source disappears.
  const dropped = planImporter(registry, undefined, { ...idle, pending: { hash: "abc", confirmed: false } });
  assert.deepEqual(dropped.decision.events, ["dropped", "held"]);
  assert.equal(dropped.decision.allow, false);
});

test("planImporter keeps rules the registry retains out of the batch", async () => {
  const { registry, drafts } = await seededDrafts();
  const rule = drafts.rules[0]!;
  const other = { ...rule, id: rule.id + ".other-source" };
  const plan = planImporter(registry, { ...drafts, rules: [other] }, idle, {}, "https://example.test/source");
  assert.ok(!plan.diff?.added.some(({ id }) => id === other.id));
});

test("planImporter takes no budget for a draft that only restates a reviewed rule", async () => {
  const { registry, drafts } = await seededDrafts();
  const rule = drafts.rules[0]!;
  const changes = (draft: typeof rule, current = rule) => {
    const rules = registry.rules.map((item) => (item.id === rule.id ? current : item));
    return planImporter({ ...registry, rules }, { ...drafts, rules: [draft] }, idle).diff!.changed.length;
  };
  const extra = { url: "https://example.com/second", title: "Second source", accessedAt: "2026-12-01" };
  const reviewed = { ...rule, sources: [...rule.sources, extra] };
  assert.equal(changes(rule, reviewed), 0);
  assert.equal(changes({ ...rule, confidence: "tentative", confidenceNote: "Drafted." }), 0);
  assert.equal(changes({ ...rule, summary: rule.summary + " Changed." }, reviewed), 1);
  assert.equal(changes({ ...rule, sources: [...rule.sources, extra] }), 1);
});

test("planImporter never withdraws a tag line Docker stopped declaring", async () => {
  const registry = validateRegistryV2(await readFile("registry/container.json", "utf8"));
  assert.ok(registry.rules.some((rule) => rule.provenance.importer === "container-tags"));
  const none = { importer: "container-tags", ecosystem: "container", observedAt: "2026-12-30", rules: [], notes: [] };
  const plan = planImporter(registry, { ...none, sourceRows: 3 }, idle);
  assert.deepEqual(plan.diff!.removed, []);
  assert.deepEqual(plan.reasons, []);
  assert.equal(plan.decision.allow, true);
});

test("planImporter admits an unchanged source, and confirms a held one on the next identical run", async () => {
  const { registry, drafts } = await seededDrafts();
  const first = planImporter(registry, drafts, idle, {}, "https://example.test/source");
  assert.ok(first.hash);
  assert.ok(first.diff);
  assert.ok(first.limited);
  assert.deepEqual(first.decision, { events: [], allow: true });

  const empty = planImporter(registry, { ...drafts, rules: [] }, idle);
  assert.equal(empty.hash, undefined);
  assert.equal(empty.decision.allow, false);

  const sameSourceLater = planImporter(
    registry,
    drafts,
    { ...idle, pending: { hash: first.hash!, confirmed: false } },
    {},
    "https://example.test/source",
  );
  assert.deepEqual(sameSourceLater.decision, { events: ["confirmed"], allow: true });
  const changedSource = planImporter(
    registry,
    drafts,
    { ...idle, pending: { hash: first.hash!, confirmed: true } },
    {},
    "https://example.test/other",
  );
  assert.deepEqual(changedSource.decision.events, ["dropped"]);
});

test("planImporter batches claims-only drafts and confirms an identical retry", async () => {
  const registry = validateRegistryV2(await readFile("registry/distro.json", "utf8"));
  const template = registry.supportContext?.claims[0];
  assert.ok(template);
  const limit = limitFor("added", registry.rules.length);
  const claims = Array.from({ length: limit + 1 }, (_, index) => ({
    ...template,
    id: `distro.debian.fixture.claim-${index}`,
  }));
  const drafts: DraftRegistry = {
    importer: "debian-support-depth",
    ecosystem: "distro",
    observedAt: "2026-12-08",
    rules: [],
    notes: [],
    supportContext: { claims },
  };
  const first = planImporter(registry, drafts, idle, {}, "https://example.test/source");
  assert.deepEqual(first.reasons, []);
  assert.ok(first.hash);
  assert.equal(first.limited?.batch.added.length, 0);
  assert.equal(first.limited?.supportContext?.added.length, limit);
  assert.equal(first.limited?.carried.added, 1);
  assert.equal(first.decision.allow, true);
  assert.deepEqual(first.decision.events, []);

  const second = planImporter(
    registry,
    drafts,
    { ...idle, pending: { hash: first.hash, confirmed: false } },
    {},
    "https://example.test/source",
  );
  assert.equal(second.hash, first.hash);
  assert.equal(second.decision.allow, true);
  assert.deepEqual(second.decision.events, ["confirmed"]);
});

test("planImporter batches only the changes a moved source repeated", async () => {
  const { registry, drafts } = await seededDrafts();
  const base = drafts.rules[0]!;
  const added = (index: number) => ({ ...base, id: `${base.id}.spike-${index}`, purl: `${base.purl}-${index}` });
  const rules = Array.from({ length: policy.publisherPackages + 1 }, (_, index) => added(index));
  const first = planImporter(registry, { ...drafts, rules }, idle);
  assert.equal(first.decision.allow, false);

  const moved = [...rules.slice(1), added(99)];
  const second = planImporter(registry, { ...drafts, rules: moved }, { ...idle, pending: first.decision.pending! });
  assert.equal(second.decision.allow, true);
  assert.ok(second.limited!.batch.added.length > 0);
  assert.ok(second.limited!.batch.added.every(({ id }) => second.decision.only!.has(id)));
  assert.ok(!second.decision.only!.has(added(99).id));
});

// The entry point runs only as a script, so exercise it in a scratch checkout with real files.
interface Scratch {
  dir: string;
  state: string;
  run(args: string[], summary?: string): ReturnType<typeof spawnSync>;
  git(...args: string[]): string;
}

async function scratch(options: { lastRun?: number; version?: number; status?: string; draft?: DraftRegistry } = {}) {
  const dir = await mkdtemp(join(tmpdir(), "ebb-importer2-"));
  const state = join(dir, "state");
  await mkdir(state);
  const git = (...args: string[]) =>
    execFileSync("git", ["-c", "user.name=Test", "-c", "user.email=test@example.com", ...args], {
      cwd: dir,
      encoding: "utf8",
    }).trim();
  git("init", "--quiet");
  git("commit", "--quiet", "--allow-empty", "-m", "base");
  await mkdir(join(dir, "registry"));
  await copyFile(resolve("registry/npm.json"), join(dir, "registry/npm.json"));
  await writeFile(
    join(state, "quarantine.json"),
    JSON.stringify({ version: options.version ?? 1, lastRun: options.lastRun ?? 0, events: [] }),
  );
  await writeFile(join(state, "switches.json"), "{}");
  await writeFile(join(state, "generation-status"), `${options.status ?? "failure"}\n`);
  if (options.draft) await writeFile(join(state, "source.json"), JSON.stringify(options.draft));
  const run = (args: string[], summary = "") =>
    spawnSync(process.execPath, [resolve("dist/tools/safety/importer.js"), ...args], {
      cwd: dir,
      encoding: "utf8",
      env: {
        ...process.env,
        NODE_OPTIONS: [process.env.NODE_OPTIONS, "--preserve-symlinks-main"].filter(Boolean).join(" "),
        GITHUB_STEP_SUMMARY: summary,
      },
    });
  return { dir, state, run, git } satisfies Scratch;
}

const json = async (path: string) => JSON.parse(await readFile(path, "utf8"));

test("the importer entry point rejects missing arguments and unsafe run identities", async () => {
  const env = await scratch();
  try {
    const usage = env.run(["npm-deprecated", env.state]);
    assert.notEqual(usage.status, 0);
    assert.match(usage.stderr, /Usage: importer/u);
    for (const args of [
      ["Not A Slug", env.state, "1", "1"],
      ["npm-deprecated", env.state, "one", "1"],
      ["npm-deprecated", env.state, "1", "-1"],
    ]) {
      const result = env.run(args);
      assert.notEqual(result.status, 0);
      assert.match(result.stderr, /Invalid importer run identity/u);
    }
  } finally {
    await rm(env.dir, { recursive: true, force: true });
  }
});

test("a stale run, a policy version change or a skipped generation leaves every state file untouched", async () => {
  for (const options of [{ lastRun: 5 }, { version: 99 }, { status: "skipped" }, { status: "cancelled" }]) {
    const env = await scratch(options);
    try {
      const result = env.run(["npm-deprecated", env.state, "5", "1"]);
      assert.equal(result.status, 0, result.stderr);
      assert.equal(result.stdout, "");
      assert.equal((await json(join(env.state, "switches.json"))).constructor, Object);
      assert.deepEqual(await json(join(env.state, "switches.json")), {});
      await assert.rejects(readFile(join(env.state, "decision")), { code: "ENOENT" });
    } finally {
      await rm(env.dir, { recursive: true, force: true });
    }
  }
});

test("a failed source is recorded as a held run with a quarantine event and a summary", async () => {
  const env = await scratch();
  try {
    const summary = join(env.dir, "summary.md");
    const result = env.run(["npm-deprecated", env.state, "7", "1"], summary);
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /### npm-deprecated safety policy v1/u);
    assert.match(result.stdout, /on \(initial\), held\./u);
    assert.match(result.stdout, /No valid source data/u);
    assert.equal(await readFile(summary, "utf8"), result.stdout);
    assert.equal(await readFile(join(env.state, "decision"), "utf8"), "hold");
    const state = await json(join(env.state, "quarantine.json"));
    assert.equal(state.lastRun, 7);
    assert.deepEqual(
      state.events.map(({ event, reasons }: { event: string; reasons: string[] }) => [event, reasons]),
      [["held", ["source failure"]]],
    );
    assert.equal((await json(join(env.state, "switches.json")))["npm-deprecated"].status, "on");
  } finally {
    await rm(env.dir, { recursive: true, force: true });
  }
});

test("a data rollback trailer for the importer switches it off until clean dry runs return", async () => {
  const env = await scratch();
  try {
    env.git(
      "commit",
      "--quiet",
      "--allow-empty",
      "-m",
      "Revert data\n\nEbb-Data-Rollback: deadbeef\nEbb-Importer: npm-deprecated",
    );
    const result = env.run(["npm-deprecated", env.state, "3", "1"]);
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /off \(data rollback\)/u);
    const switches = await json(join(env.state, "switches.json"));
    assert.equal(switches["npm-deprecated"].status, "off");
    assert.equal(switches["npm-deprecated"].rollback, env.git("rev-parse", "HEAD"));
    // Another importer is unaffected by this importer's rollback.
    const other = env.run(["pypi-status", env.state, "4", "1"]);
    assert.match(other.stdout, /on \(initial\)/u);
  } finally {
    await rm(env.dir, { recursive: true, force: true });
  }
});

test("a draft artifact for another importer or an invalid ecosystem is refused", async () => {
  for (const patch of [{ importer: "someone-else" }, { ecosystem: "Not Valid" }]) {
    const { drafts } = await seededDrafts();
    const env = await scratch({ status: "success", draft: { ...drafts, ...patch } });
    try {
      const result = env.run(["npm-deprecated", env.state, "2", "1"]);
      assert.notEqual(result.status, 0);
      assert.match(result.stderr, /Unexpected draft artifact/u);
      assert.deepEqual(await json(join(env.state, "switches.json")), {});
    } finally {
      await rm(env.dir, { recursive: true, force: true });
    }
  }
});

test("an empty draft is quarantined without promotion and reports every draft disposition", async () => {
  for (const [importer, report, holds] of [
    ["npm-deprecated", "npm-promotion-report.json", false],
    ["pypi-status", "promotion-report.json", true],
  ] as const) {
    const { drafts } = await seededDrafts();
    const env = await scratch({ status: "success", draft: { ...drafts, importer, rules: [], observedPurls: [] } });
    try {
      await writeFile(join(env.state, "source-hash"), "abc\n");
      const result = env.run([importer, env.state, "9", "1"]);
      assert.equal(result.status, 0, result.stderr);
      assert.match(result.stdout, /Quarantined without promotion\./u);
      assert.match(result.stdout, /held/u);
      assert.equal(await readFile(join(env.state, "decision"), "utf8"), "hold");
      const written = await json(join(env.state, report));
      assert.equal(written.importer, importer);
      assert.equal(written.observedAt, "2026-12-08");
      assert.deepEqual(written.drafts, {});
      assert.deepEqual(written.holds, holds ? ["empty or failed source"] : undefined);
      const state = await json(join(env.state, "quarantine.json"));
      assert.deepEqual(
        state.events.map(({ event }: { event: string }) => event),
        ["held"],
      );
      assert.equal(state.pending, undefined);
    } finally {
      await rm(env.dir, { recursive: true, force: true });
    }
  }
});

test("an unchanged draft records a clean run without promoting or modifying the registry", async (t) => {
  const { drafts } = await seededDrafts();
  const env = await scratch({ status: "success", draft: { ...drafts, importer: "test-importer" } });
  t.after(() => rm(env.dir, { recursive: true, force: true }));
  const path = join(env.dir, "registry/npm.json");
  const original = await readFile(path);
  const routes = join(env.dir, "dist/tools/site-data");
  await mkdir(routes, { recursive: true });
  await writeFile(
    join(routes, "pack-routes.js"),
    'require("node:fs").copyFileSync("registry/npm.json", "packed.json");',
  );
  const result = env.run(["test-importer", env.state, "1", "1"]);
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /"promoted":\[\]/);
  assert.equal(await readFile(join(env.state, "decision"), "utf8"), "clean");
  assert.deepEqual(await readFile(path), original);
  assert.deepEqual(await readFile(join(env.dir, "packed.json")), original);
});

test("a few rejected drafts keep a run clean only when others passed", () => {
  assert.equal(cleanBatch(0, 0), true);
  assert.equal(cleanBatch(policy.failedDrafts, 1), true);
  assert.equal(cleanBatch(policy.failedDrafts + 1, 9), false);
  assert.equal(cleanBatch(1, 0), false);
});

test("a readable source with no drafts is not empty, and a moved source commit is the same change", async () => {
  const { registry, drafts } = await seededDrafts();
  const none = { ...drafts, rules: [], observedPurls: [] };
  assert.deepEqual(planImporter(registry, none, idle).reasons, ["empty or failed source"]);
  const read = planImporter({ ...registry, rules: [] }, { ...none, sourceRows: 3 }, idle);
  assert.deepEqual(read.reasons, []);
  assert.ok(read.hash);
  const at = (commit: string) => {
    const rule = drafts.rules[0]!;
    const url = `https://github.com/o/r/blob/${commit.repeat(40)}/README.md`;
    return { ...drafts, rules: [{ ...rule, sources: [{ ...rule.sources[0]!, url }] }] };
  };
  const signatures = (commit: string) => {
    const next = at(commit);
    return changeSignatures(next, planImporter({ ...registry, rules: [] }, next, idle).diff!);
  };
  assert.deepEqual(signatures("a"), signatures("b"));
});
