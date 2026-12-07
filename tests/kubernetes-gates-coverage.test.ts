import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import {
  type GateSnapshot,
  gateRemovals,
  kubernetesGateImporter,
  readGate,
  readGateDirectory,
} from "../tools/importers/kubernetes-gates.js";

const SHA = "a".repeat(40);
const script = join(process.cwd(), "dist", "tools", "importers", "kubernetes-gates.js");

function gateText(
  title: string,
  removed: boolean | string | undefined,
  toVersion: string | undefined,
  stage = "stable",
) {
  const lines = ["---", `title: ${title}`, "content_type: feature_gate"];
  if (removed !== undefined) lines.push(`removed: ${removed}`);
  lines.push("stages:", `  - stage: ${stage}`, "    defaultValue: true", '    fromVersion: "1.20"');
  if (toVersion) lines.push(`    toVersion: "${toVersion}"`);
  lines.push("---", "body");
  return lines.join("\n");
}

test("readGate parses front matter and rejects malformed input", () => {
  const gate = readGate("a.md", gateText("Alpha", true, "1.27"));
  assert.equal(gate?.name, "Alpha");
  assert.equal(gate?.removed, true);
  assert.equal(gate?.stages[0]?.toVersion, "1.27");
  assert.equal(readGate("a.md", gateText("Alpha", undefined, undefined))?.removed, false);
  assert.equal(readGate("a.md", "---\ncontent_type: concept\n---\n"), undefined);
  assert.throws(() => readGate("a.md", "no front matter"), /missing YAML front matter/);
  assert.throws(() => readGate("a.md", "---\ncontent_type: feature_gate\ntitle: 1bad\nstages: []\n---\n"), /invalid/);
  assert.throws(() => readGate("bad name.md", gateText("Alpha", true, "1.27")), /invalid feature gate/);
  assert.throws(() => readGate("a.md", gateText("Alpha", '"yes"', "1.27")), /invalid removed flag/);
});

test("readGateDirectory validates commit data and duplicate gates", async () => {
  const dir = await mkdtemp(join(tmpdir(), "ebb-gates-"));
  try {
    assert.throws(() => readGateDirectory(dir, "short"), /full Kubernetes website commit/);
    assert.throws(() => readGateDirectory(dir, SHA, "not-a-date"), /YYYY-MM-DD/);
    assert.throws(() => readGateDirectory(dir, SHA), /No Kubernetes feature gate/);
    await writeFile(join(dir, "a.md"), gateText("Alpha", true, "1.27"));
    await writeFile(join(dir, "b.md"), gateText("alpha", true, "1.27"));
    await writeFile(join(dir, "note.txt"), "ignored");
    assert.throws(() => readGateDirectory(dir, SHA), /Duplicate feature gate/);
    await rm(join(dir, "b.md"));
    const snapshot = readGateDirectory(dir, SHA, "2026-01-02");
    assert.equal(snapshot.websiteCommitDate, "2026-01-02");
    assert.equal(snapshot.gates.length, 1);
    assert.equal(readGateDirectory(dir, SHA).websiteCommitDate, undefined);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

const entry = (name: string, last: object | undefined, removed = true) =>
  ({ name, file: `${name}.md`, sha256: "x", removed, stages: last ? [last] : [] }) as never;

function snapshotOf(): GateSnapshot {
  return {
    websiteCommit: SHA,
    websiteCommitDate: "2026-01-02",
    gates: [
      entry("Good", { stage: "stable", defaultValue: true, fromVersion: "1.20", toVersion: "1.27" }),
      entry("Beta", { stage: "beta", defaultValue: false, fromVersion: "1.20", toVersion: "1.27" }),
      entry("NoMinor", { stage: "stable", defaultValue: true, fromVersion: "1.20" }),
      entry("Old", { stage: "stable", defaultValue: true, fromVersion: "1.1", toVersion: "1.10" }),
      entry("BadStage", { stage: "weird", defaultValue: true, fromVersion: "1.20", toVersion: "1.27" }),
      entry("BadDefault", { stage: "stable", defaultValue: "x", fromVersion: "1.20", toVersion: "1.27" }),
      entry("Unannounced", { stage: "stable", defaultValue: true, fromVersion: "1.20", toVersion: "1.60" }),
      entry("NoStages", undefined),
      entry("Kept", { stage: "stable", defaultValue: true, fromVersion: "1.20" }, false),
    ],
  };
}

test("gateRemovals explains every unusable removal", () => {
  const reasons = Object.fromEntries(gateRemovals(snapshotOf()).map((r) => [r.name, r.reason]));
  assert.equal(reasons.Good, undefined);
  assert.equal(reasons.Beta, undefined);
  assert.match(reasons.NoMinor ?? "", /No final Kubernetes minor/);
  assert.match(reasons.Old ?? "", /before Kubernetes 1\.25/);
  assert.match(reasons.BadStage ?? "", /Unusable final stage/);
  assert.match(reasons.BadDefault ?? "", /Unusable final stage/);
  assert.match(reasons.Unannounced ?? "", /No verified release announcement/);
  assert.match(reasons.NoStages ?? "", /No final Kubernetes minor/);
  assert.equal("Kept" in reasons, false);
});

test("importer emits rules, notes, and requires a snapshot", async () => {
  const ctx = { now: new Date("2026-12-07T00:00:00Z"), fetchText: async () => "" };
  await assert.rejects(() => kubernetesGateImporter().import(ctx), /--gate-website/);
  const withDate = await kubernetesGateImporter(snapshotOf()).import(ctx);
  assert.equal(withDate.rules.length, 2);
  const good = withDate.rules.find((r) => r.id.includes(".good."));
  assert.match(good?.summary ?? "", /always enabled/);
  assert.ok(good?.sources.some((s) => s.archiveUrl?.includes(SHA)));
  const beta = withDate.rules.find((r) => r.id.includes(".beta."));
  assert.doesNotMatch(beta?.summary ?? "", /always/);
  assert.equal(withDate.notes.length, 6);

  const undated = { ...snapshotOf() } as { websiteCommitDate?: string } & GateSnapshot;
  delete undated.websiteCommitDate;
  const result = await kubernetesGateImporter(undated).import(ctx);
  assert.ok(result.rules[0]?.sources.every((s) => (s.title.includes("pinned") ? s.archiveUrl === undefined : true)));
});

test("cli writes a snapshot file and rejects missing arguments", async () => {
  const dir = await mkdtemp(join(tmpdir(), "ebb-gates-cli-"));
  try {
    await writeFile(join(dir, "a.md"), gateText("Alpha", true, "1.27"));
    const out = join(dir, "snapshot.json");
    const ok = spawnSync(process.execPath, [script, dir, SHA, out, "2026-01-02"], { encoding: "utf8" });
    assert.equal(ok.status, 0, ok.stderr);
    assert.equal(JSON.parse(await readFile(out, "utf8")).gates[0].name, "Alpha");
    const bad = spawnSync(process.execPath, [script], { encoding: "utf8" });
    assert.notEqual(bad.status, 0);
    assert.match(bad.stderr, /Usage: kubernetes-gates/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
