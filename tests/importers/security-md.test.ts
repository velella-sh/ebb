import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { policies, securityMd, supportTable } from "../../tools/importers/security-md.js";
import { execute } from "../../tools/importers/run.js";
import { readRecording, replayContext } from "../../tools/importers/recording.js";
import { registryClaim } from "../../tools/rule-checks/machine/claim.js";
import { verifyRegistry, type Verdict } from "../../tools/precision/verify-registry.js";
import { summarize } from "../../tools/precision/report.js";
import { precisionGate } from "../../tools/safety/precision-gate.js";
import type { RegistryV2 } from "../../src/registry.js";

const replay = "tests/importers/recordings/security-md-lines.json";
const bundled: RegistryV2 = JSON.parse(readFileSync("registry/shards/npm/04-security.json", "utf8"));

test("replay the selected release policies and independently audit every promoted row", async () => {
  const top = JSON.parse(readFileSync("tools/importers/selection/npm-top.json", "utf8")).packages.map(
    (p: { name: string }) => p.name,
  );
  const names = policies.map((p) => p.name);
  assert.deepEqual(names, [...new Set(names)].sort());
  for (const name of names) assert.ok(top.includes(name));
  const drafts = await execute(securityMd, { replay });
  assert.equal(drafts.rules.length, 2);
  assert.equal(drafts.notes.filter((note) => note.includes("explicitly supported")).length, 7);
  assert.match(drafts.notes.find((note) => note.startsWith("Quarantined nanoid")) ?? "", /conflicts/);
  const captured = await readRecording(replay);
  const context = replayContext(captured);
  const results = new Map<string, Verdict>();
  assert.equal(bundled.rules.length, drafts.rules.length);
  for (const rule of bundled.rules) {
    const draft = drafts.rules.find((d) => d.id === rule.id)!;
    for (const key of [
      "purl",
      "vers",
      "event",
      "sources",
      "title",
      "summary",
      "severity",
      "noDeadline",
      "noSuccessor",
      "singleSource",
    ] as const)
      assert.deepEqual(rule[key], draft[key]);
    assert.equal(rule.provenance.method, "upstream");
    assert.equal(rule.provenance.importer, securityMd.id);
    assert.match(rule.provenance.reviewer, /^ebb-gates@/);
    const url = rule.sources[0]!.url;
    const capture = captured.responses.find((r) => r.url === url)!;
    const body = capture.body!,
      sha256 = capture.sha256!;
    const refs = capture.claimPointers!.map((pointer) => ({ url, pointer, sha256 }));
    const claims = (text: string) => new Map([[url, { url, body: text, sha256, at: captured.recordedAt }]]);
    assert.equal(registryClaim(rule, refs, claims(body)).reason, undefined);
    for (const change of [
      { vers: "vers:npm/*" },
      { purl: "pkg:npm/other" },
      { deadline: "2026-12-20" },
      { sources: [{ ...rule.sources[0]!, archiveUrl: undefined }] },
    ]) {
      assert.ok(registryClaim({ ...rule, ...change } as typeof rule, refs, claims(body)).reason);
    }
    assert.ok(registryClaim(rule, refs, claims(body + "!")).reason);
    results.set(rule.id, (await verifyRegistry(rule, context.fetchText)) ?? "unverified");
  }
  const group = summarize(securityMd.id, bundled.rules.length, results);
  assert.equal(group.precision, 1);
  assert.equal(
    precisionGate([{ date: captured.recordedAt, seed: "all", groups: [group] }], securityMd.id)?.paused,
    false,
  );
});

test("reject forged release, fork, mirror and changed policy evidence", async () => {
  for (const [prefix, edit] of [
    ["https://registry.npmjs.org/", { gitHead: "a".repeat(40) }],
    ["https://api.github.com/", { full_name: "other/project" }],
    ["https://api.github.com/", { fork: true }],
    ["https://api.github.com/", { mirror_url: "https://example.org" }],
    ["https://raw.githubusercontent.com/", null],
  ] as const) {
    const recording = await readRecording(replay);
    for (const response of recording.responses)
      if (response.url.startsWith(prefix))
        response.body = edit ? JSON.stringify({ ...JSON.parse(response.body!), ...edit }) : "changed";
    const result = await securityMd.import(replayContext(recording));
    assert.deepEqual(result.rules, []);
    assert.equal(result.notes.filter((note) => note.startsWith("Quarantined")).length, 4);
  }
});

test("accept only an unambiguous supported versions section", () => {
  const header = "## Supported Versions\n| Version | Supported |\n| --- | --- |\n";
  const row = "| 2.x | :x: |";
  assert.deepEqual(supportTable(header + row).rows, [
    { label: "2.x", vers: "vers:npm/>=2.0.0|<3.0.0", supported: false },
  ]);
  for (const body of [
    "",
    header + "| latest | ❌ |",
    header + row + "\n| 2.1.x | ✅ |",
    header + row + "\n| 3.x | partial |",
    header + row + "\n" + header + row,
    "<!--\n" + header + row + "\n-->",
    "~~~\n" + header + row + "\n~~~",
    header + row + " extra",
  ]) {
    assert.deepEqual(supportTable(body).rows, []);
    assert.ok(supportTable(body).reason);
  }
});
