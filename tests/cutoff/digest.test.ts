import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { cutoffData } from "../../src/mcp/resources/cutoff-data.js";
import { McpServer } from "../../src/mcp/server.js";
import type { RegistryV2Rule } from "../../src/registry.js";
import { budget, cutoffDigest, json, markdown, type Digest } from "../../tools/site-data/cutoff.js";
import { rpc } from "../../tools/contracts/mcp.js";

const model = { model: "example", cutoffSource: "https://example.org", cutoff: "2024-02" };
function rule(id: string, deadline: string): RegistryV2Rule {
  return {
    id,
    deadline,
    ecosystem: "npm",
    purl: "pkg:npm/example",
    vers: "vers:npm/*",
    event: "end-of-life",
    title: id,
    summary: id,
    severity: "high",
    sources: [{ title: "source", url: "https://example.org" }],
    provenance: { observedAt: deadline, reviewedAt: deadline, reviewer: "test", method: "manual" },
  };
}

test("cutoffs exclude the whole declared month or day and include the release day", async () => {
  const rules = [
    rule("leap", "2024-02-29"),
    rule("b", "2024-03-01"),
    rule("a", "2024-03-01"),
    rule("future", "2024-03-02"),
    { ...rule("estimate", "2024-03-01"), estimated: true },
    { ...rule("missing", "2024-03-01"), sources: [] },
  ];
  const version = "2024.03.01.2";
  assert.equal(cutoffDigest({ model: "unknown" }, version, rules), undefined);
  await assert.rejects(rpc(new McpServer(), "resources/read", { uri: "ebb://cutoff/unknown" }), /resource/i);
  assert.throws(() => cutoffDigest({ ...model, cutoff: "2024-02-30" }, version, rules));
  for (const cutoff of ["2024-02", "2024-02-29"]) {
    const result = cutoffDigest({ ...model, cutoff }, version, rules)!;
    assert.deepEqual(
      result.events.map((e) => e.ruleId),
      ["a", "b"],
    );
    assert.equal(result.asOf, "2024-03-01");
    assert.equal(result.truncated, false);
  }
  assert.equal(cutoffDigest({ ...model, trainingCutoff: "2024-03" }, version, rules)?.total, 0);
});

test("a UTF-8 budget returns a shared whole-event prefix", () => {
  const rules = Array.from({ length: 100 }, (_, i) => rule("é".repeat(140) + i, "2024-03-01"));
  const result = cutoffDigest(model, "2024.03.01", rules)!;
  assert.equal(result.total, 100);
  assert.ok(result.truncated && result.events.length > 0);
  assert.ok(Buffer.byteLength(json(result)) <= budget && Buffer.byteLength(markdown(result)) <= budget);
  const next = { ...result, events: [...result.events, result.events[0]!] };
  assert.ok(Buffer.byteLength(json(next)) > budget || Buffer.byteLength(markdown(next)) > budget);
});

test("every sourced model has a bounded snapshot with matching evidence", () => {
  const snapshots: (typeof model & { trainingCutoff?: string })[] = JSON.parse(
    readFileSync("evals/cutoff/models.json", "utf8"),
  );
  assert.deepEqual(
    Object.keys(cutoffData),
    snapshots.filter((s) => (s.trainingCutoff || s.cutoff) && s.cutoffSource).map((s) => s.model),
  );
  for (const s of snapshots) {
    if (!(s.trainingCutoff || s.cutoff) || !s.cutoffSource) continue;
    const text = cutoffData[s.model]!;
    const d: Digest = JSON.parse(text);
    assert.equal(d.model, s.model);
    assert.equal(d.cutoff, s.trainingCutoff ?? s.cutoff);
    assert.equal(d.cutoffSource, s.cutoffSource);
    assert.equal(d.asOf, d.dataVersion.slice(0, 10).replaceAll(".", "-"));
    assert.equal(d.truncated, d.total > d.events.length);
    assert.ok(
      d.events.length &&
        d.events.every((e) => e.source && e.deadline <= d.asOf && e.deadline.slice(0, d.cutoff.length) > d.cutoff),
    );
    assert.ok(Buffer.byteLength(text) <= budget && Buffer.byteLength(markdown(d)) <= budget);
  }
});

const base = process.env.EBB_CUTOFF_PUBLIC;
test("public bytes match the files verified against the installed server", { skip: !base }, async () => {
  const files = Object.keys(cutoffData)
    .flatMap((m) => [m + ".json", m + ".md"])
    .sort();
  const hash = createHash("sha256");
  for (const file of files) {
    const response = await fetch(new URL(file, base));
    assert.ok(response.ok, file);
    hash.update(new Uint8Array(await response.arrayBuffer()));
  }
  assert.equal(hash.digest("hex"), process.env.EBB_CUTOFF_SHA256);
});
