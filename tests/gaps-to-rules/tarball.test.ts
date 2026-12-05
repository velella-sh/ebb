import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { validateRegistryV2 } from "../../src/registry.js";
import { hasArchiveReference } from "../../tools/archive-reference.js";
import { PENDING_REVIEWER, type DraftRegistry } from "../../tools/importers/types.js";
import { packageTarball } from "../package-tarball.js";

const examples: Record<string, readonly [version: string, outside?: string]> = {
  "mariadb-community-10.6": ["10.6.28", "10.11.19"],
  "rust.crate.ansi-term.unmaintained": ["0.12.1"],
  "rust.crate.atty.unmaintained": ["0.2.14"],
  "rust.crate.failure.unmaintained": ["0.1.8"],
  "rust.crate.tempdir.unmaintained": ["0.3.7"],
  "azure-postgresql-14-standard": ["14.12.0", "15.1.0"],
  "cloud-sql-postgresql-14-extended-start": ["14.20.0", "15.15.0"],
  "mariadb-community-10.11": ["10.11.19", "10.6.28"],
  "aurora-15-standard": ["15.19.0", "15.1.0"],
  "mariadb-community-11.8": ["11.8.9", "11.4.13"],
  "mariadb-community-11.4": ["11.4.13", "11.8.9"],
  "mariadb-community-12.3": ["12.3.3"],
  "cloud-sql-postgresql-14-deprecation": ["14.20.0", "15.15.0"],
  "aurora-15-extended": ["15.10.0", "15.12.0"],
  "azure-postgresql-14-extended": ["14.12.0", "15.1.0"],
  "ef6-6.0": ["6.0.0", "6.1.0"],
  "ef6-6.1": ["6.1.0", "6.2.0"],
  "ef6-6.2": ["6.2.0", "6.3.0"],
  "ef6-6.3": ["6.3.0", "6.4.0"],
  "ef6-6.4": ["6.4.0", "6.5.0"],
};

const verify = `
import assert from "node:assert/strict";
import { Socket } from "node:net";
import input from "./input.json" with { type: "json" };

function offline() { throw new Error("packed check attempted network access"); }
Socket.prototype.connect = offline;
globalThis.fetch = offline;

const { check, createEbb } = await import("@velella/ebb");
const candidate = createEbb({ ecosystems: [input.rules], asOf: input.asOf });
const events = {
  deprecated: "deprecated",
  "end-of-support": "unsupported",
  "scheduled-end-of-life": "scheduled",
  "end-of-active-support": "scheduled",
  "end-of-extended-support": "scheduled",
};
for (const { key, kind, component, version, outside, rule } of input.cases) {
  const packed = check(component, version, { asOf: input.asOf });
  if (kind === "stale-rule") {
    assert.equal(packed.status, "deprecated", key);
    assert.ok(packed.matches.some(({ ruleId }) => ruleId === key), key);
    continue;
  }

  if (!rule) {
    assert.deepEqual(packed.matches, [], key);
    assert.deepEqual(candidate.check(component, version).matches, [], key);
    continue;
  }

  const packedMatch = packed.matches.find(({ ruleId }) => ruleId === rule.id);
  if (!packedMatch) assert.deepEqual(packed.matches, [], key);
  const found = candidate.check(component, version).matches.find(({ ruleId }) => ruleId === rule.id);
  assert.ok(found, key);
  assert.equal(found.date, rule.deadline ?? null, key);
  assert.equal(found.event, events[rule.event], key);
  if (packedMatch) {
    assert.equal(packedMatch.date, found.date, key);
    assert.equal(packedMatch.event, found.event, key);
  }
  assert.ok(!candidate.check(component, outside).matches.some(({ ruleId }) => ruleId === rule.id), key);
}
`;

test("the installed release checks each frozen gap and rehearses the pending rules offline", () => {
  const ranking = JSON.parse(readFileSync("metrics/coverage/top-gaps.json", "utf8")) as {
    asOf: string;
    rows: {
      key: string;
      kind: string;
      component: string;
      registry: string;
      coveredBy?: { event: string; deadline?: string; vers: string };
    }[];
  };
  assert.deepEqual(
    Object.keys(examples),
    ranking.rows.map(({ key }) => key),
  );
  const drafts = ["gaps-managed-database", "gaps-entity-framework"].flatMap((name) => {
    const { ecosystem, rules } = JSON.parse(
      readFileSync(`importer-drafts/review/${name}.json`, "utf8"),
    ) as DraftRegistry;
    return validateRegistryV2({ schemaVersion: "ebb.registry.v2", ecosystem, rules }).rules;
  });
  const pending = new Map(drafts.map((rule) => [rule.id, rule]));
  const cases = ranking.rows.map((row) => {
    const [version, outside] = examples[row.key]!;
    if (row.kind === "stale-rule" || row.key === "mariadb-community-12.3") return { ...row, version };
    const id = `${row.registry.replace(/\.json$/u, "")}.${row.key}`;
    const rule = pending.get(id);
    assert.ok(rule, row.key);
    assert.ok(outside, row.key);
    pending.delete(id);
    assert.equal(rule.purl, row.component);
    assert.equal(rule.provenance.reviewer, PENDING_REVIEWER);
    assert.ok(rule.confidence, row.key);
    assert.ok(rule.sources.every(({ archiveUrl, archivedAt }) => hasArchiveReference(archiveUrl, archivedAt)));
    if (row.coveredBy) {
      assert.equal(rule.event, row.coveredBy.event);
      assert.equal(rule.vers, row.coveredBy.vers);
      assert.equal(rule.deadline, row.coveredBy.deadline);
    }
    return { ...row, version, outside, rule };
  });
  assert.equal(pending.size, 0);

  const cwd = mkdtempSync(join(tmpdir(), "ebb-rank-gaps-"));
  try {
    const tarball = packageTarball(process.cwd(), cwd);
    writeFileSync(join(cwd, "package.json"), '{"private":true,"type":"module"}');
    writeFileSync(join(cwd, "input.json"), JSON.stringify({ asOf: ranking.asOf, rules: drafts, cases }));
    writeFileSync(join(cwd, "verify.mjs"), verify);
    const npm = process.platform === "win32" ? "npm.cmd" : "npm";
    const env = { ...process.env, EBB_DATA_DIR: join(cwd, "data") };
    execFileSync(npm, ["install", "--offline", "--ignore-scripts", "--no-audit", "--no-fund", tarball], { cwd, env });
    execFileSync(process.execPath, ["verify.mjs"], { cwd, env });
  } finally {
    rmSync(cwd, { force: true, recursive: true });
  }
});
