import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { readCases, registryRules } from "../../tools/rules/rule-cases.js";
import { packageTarball } from "../package-tarball.js";

const baseline = {
  ruby: 19,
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
const samples = [
  ["gem/paperclip", "6.1.0", "deprecated", null, "ruby.gem.paperclip.deprecated", "https://raw.githubusercontent.com/thoughtbot/paperclip/master/README.md", "gem/base64", "0.2.0"],
  ["generic/ios-sdk", "17.5.0", "unsupported", "2025-04-24", "swift.app-store.ios-sdk-17", "https://developer.apple.com/news/?id=9s0rgdy9", "swift/github.com/apple/swift-numerics", "1.0.0"],
  ["generic/cmake", "3.5.0", "deprecated", "2024-11-06", "cpp.cmake.policy-below-3.10.deprecated", "https://cmake.org/cmake/help/latest/release/3.31.html", "generic/cmake-module/find-zlib", "4.0.0"],
  ["maven/com.android.billingclient/billing", "9.0.0", "scheduled", "2028-08-31", "android.play-billing.version-9", "https://developer.android.com/google/play/billing/deprecation-faq", "maven/com.android.billingclient/billing-ktx", "7.0.0"],
  ["generic/scala", "3.8.0", "unsupported", "2026-09-03", "scala.runtime.eos-3.8", "https://www.scala-lang.org/development/", "maven/org.scala-lang/scala-library", "2.13.12"],
  ["github/elixir-lang/elixir", "1.15.0", "end-of-life", "2026-06-03", "elixir.runtime.eol-1.15", "https://github.com/elixir-lang/elixir/security/policy", "hex/phoenix", "1.7.0"],
];
for (const [component, version, status, date, id, url, gap, gapVersion] of samples) {
  const result = check("pkg:" + component, version, "2026-12-19");
  assert.equal(result.status, status, component);
  assert.deepEqual(result.matches.map(m => [m.ruleId, m.date]), [[id, date]], component);
  assert.ok(result.matches[0].sources.some(s => s.url === url && s.archiveUrl && s.accessedAt), id);
  const uncovered = check("pkg:" + gap, gapVersion, "2026-12-19");
  assert.deepEqual([uncovered.status, uncovered.coverage, uncovered.matches], ["no-data", "none", []], gap);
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
    assert.ok(
      cases.some(({ localRules }) => localRules.length > 0),
      `${name} needs a matching package case`,
    );
    assert.ok(
      cases.some(({ rules }) => rules.length === 0),
      `${name} needs a non-matching package case`,
    );
    t.diagnostic(`${name}: ${before} before, ${localIds.size} in candidate`);
    return { name, count: localIds.size, cases };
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
