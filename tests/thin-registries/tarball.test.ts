import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { readCases, registryRules } from "../../tools/rule-cases.js";
import { packageTarball } from "../package-tarball.js";

const baseline = {
  osv: 2,
  scala: 3,
  swift: 3,
  cpp: 5,
  "ci-images": 5,
  elixir: 5,
  android: 6,
  rust: 6,
  shell: 7,
  deno: 8,
};

const verify = `
import assert from "node:assert/strict";
import { Socket } from "node:net";
import inventory from "./inventory.json" with { type: "json" };

function offline() { throw new Error("packed check attempted network access"); }
Socket.prototype.connect = offline;
globalThis.fetch = offline;

const { check, createEbb } = await import("@velella/ebb");
for (const { name, count, cases } of inventory) {
  const ecosystem = await import("@velella/ebb/data/ecosystems/" + name);
  assert.equal(ecosystem.ecosystem, name);
  assert.equal(ecosystem.rules.length, count);
  assert.deepEqual(ecosystem.default, ecosystem.rules);
  const local = createEbb({ ecosystems: [ecosystem] });
  for (const { purl, version, rules, localRules } of cases) {
    const ids = ({ matches }) => matches.map(({ ruleId }) => ruleId).sort();
    assert.deepEqual(ids(check(purl, version)), rules, purl + "@" + version + " / package");
    assert.deepEqual(ids(local.check(purl, version)), localRules, purl + "@" + version + " / " + name);
  }
}
assert.equal(check("pkg:npm/request", "2.88.2").status, "deprecated");
`;

test("thin ecosystem subpaths and real cases work from the installed tarball offline", async (t) => {
  const root = process.cwd();
  const casesByFile = await readCases(root);
  const rules = await registryRules(root);
  const inventory = Object.entries(baseline).map(([name, before]) => {
    const localIds = new Set(rules.filter(({ ecosystem }) => ecosystem === name).map(({ id }) => id));
    const cases = (casesByFile.get(`cases/${name}.json`) ?? [])
      .filter(({ scope }) => scope === undefined)
      .map((item) => ({
        ...item,
        rules: [...item.rules].sort(),
        localRules: item.rules.filter((id) => localIds.has(id)).sort(),
      }));
    const match = cases.find(({ localRules }) => localRules.length > 0);
    const miss = cases.find(({ rules }) => rules.length === 0);
    assert.ok(match, `${name} needs a matching package case`);
    assert.ok(miss, `${name} needs a non-matching package case`);
    t.diagnostic(`${name}: ${before} before, ${localIds.size} in candidate`);
    return { name, count: localIds.size, cases: [match, miss] };
  });

  const tmp = mkdtempSync(join(tmpdir(), "ebb-thin-registries-"));
  try {
    const tarball = packageTarball(root, tmp);
    writeFileSync(join(tmp, "package.json"), '{"private":true,"type":"module"}');
    writeFileSync(join(tmp, "inventory.json"), JSON.stringify(inventory));
    writeFileSync(join(tmp, "verify.mjs"), verify);
    const npm = process.platform === "win32" ? "npm.cmd" : "npm";
    const env = { ...process.env, EBB_DATA_DIR: join(tmp, "data") };
    execFileSync(npm, ["install", "--offline", "--ignore-scripts", "--no-audit", "--no-fund", tarball], {
      cwd: tmp,
      env,
    });
    execFileSync(process.execPath, ["verify.mjs"], { cwd: tmp, env, stdio: "pipe" });
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});
