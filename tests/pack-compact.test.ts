import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { test } from "node:test";
import { readRegistries, syntheticRegistries } from "../bench/fixtures/scale.js";
import { decodeRegistry } from "../src/packed/compact-registry.js";
import { encodeRegistry } from "../tools/build/pack-compact.js";
import { packRelease } from "../tools/build/pack-minify.js";
import { caseMatcher, readCases } from "../tools/rules/rule-cases.js";

test("the compact format round-trips the registry and deterministic 30,000-rule fixtures", async () => {
  const full = readRegistries();
  const synthetic = syntheticRegistries(full, 30_000);
  assert.deepEqual(synthetic, syntheticRegistries(full, 30_000));
  assert.equal(
    [...synthetic.values()].reduce((sum, { rules }) => sum + rules.length, 0),
    30_000,
  );
  const decoded = new Map(
    [...full].map(([name, registry]) => [name, decodeRegistry(encodeRegistry(registry)) as typeof registry]),
  );
  assert.deepEqual(decoded, full);
  for (const registry of synthetic.values()) {
    assert.deepEqual(decodeRegistry(encodeRegistry(registry)), registry, registry.ecosystem);
  }
  for (const registries of [full, decoded]) {
    const match = caseMatcher([...registries.values()].flatMap(({ rules }) => rules));
    for (const cases of (await readCases(".")).values()) {
      for (const item of cases)
        assert.deepEqual(
          match(item),
          [...item.rules].sort((a, b) => a.localeCompare(b)),
          item.purl,
        );
    }
  }
});

const npm = process.platform === "win32" ? "npm.cmd" : "npm";
const root = resolve(".");
const snapshot = `
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import * as ebb from "@velella/ebb";
const expected = JSON.parse(readFileSync("expected.json", "utf8"));
const hash = createHash("sha256");
function add(value) { hash.update(JSON.stringify(value)).update("\\n"); }
for (const name of Object.keys(expected)) {
  const { data } = await import("@velella/ebb/data/ecosystems/" + name);
  assert.deepEqual(data, expected[name], name);
  for (const { id, purl } of data.rules) {
    add(ebb.sourcesOf(id));
    add(ebb.rulesFor(purl));
  }
}
const checks = Object.values(JSON.parse(readFileSync("cases.json", "utf8"))).flat();
for (const { purl, version } of checks) add(ebb.check(purl, version));
add(ebb.checkAll(checks.map(({purl, version}) => ({purl, version}))));
add(ebb.stale({ asOf: "2099-01-01" }));
console.log(hash.digest("hex"));
`;

test("installed plain, indexed and compact packages return identical results for the full registry", async (t) => {
  const temp = mkdtempSync(join(tmpdir(), "ebb-pack-equivalence-"));
  t.after(() => rmSync(temp, { recursive: true, force: true }));
  const cases = Object.fromEntries(await readCases(root));
  const baseline = readRegistries(root);
  let plainHash: string | undefined;
  for (const compact of [false, true]) {
    const app = join(temp, compact ? "compact" : "plain");
    mkdirSync(app);
    const { filename } = packRelease({ root, destination: app, compact });
    execFileSync(npm, ["install", "--no-audit", "--no-fund", "--ignore-scripts", "--offline", join(app, filename)], {
      cwd: app,
    });
    writeFileSync(join(app, "snapshot.mjs"), snapshot);
    writeFileSync(join(app, "expected.json"), JSON.stringify(Object.fromEntries(baseline)));
    writeFileSync(join(app, "cases.json"), JSON.stringify(cases));
    const env = { ...process.env, EBB_DATA_DIR: join(app, "empty-cache"), EBB_OFFLINE: "1" };
    const run = () => execFileSync(process.execPath, ["snapshot.mjs"], { cwd: app, env, encoding: "utf8" });
    const digest = run();
    if (compact) {
      assert.equal(digest, plainHash);
    } else {
      plainHash = digest;
      const path = join(app, "node_modules/@velella/ebb/dist/src/registry-index");
      renameSync(path, `${path}.disabled`);
      assert.equal(run(), digest, "eager full-registry load matches indexed load");
    }

    const vectors = ["matching", "events", "predictions", "aliases", "vers-edges", "dates", "replacements"].flatMap(
      (name) => JSON.parse(readFileSync(join(root, "conformance/vectors", `${name}.json`), "utf8")) as unknown[],
    );
    const vectorsPath = join(app, "vectors.json");
    writeFileSync(vectorsPath, JSON.stringify(vectors));
    const report = join(app, "conformance.json");
    const bin = join(app, "node_modules/@velella/ebb/dist/src/bin.js");
    const adapter = join(app, "node_modules/@velella/ebb/dist/conformance/adapters/ebb-js.js");
    execFileSync(
      process.execPath,
      [bin, "conformance", "consumer", "--vectors", vectorsPath, "--report", report, "--", process.execPath, adapter],
      { cwd: app, env, encoding: "utf8", timeout: 60_000 },
    );
    const result = JSON.parse(readFileSync(report, "utf8"));
    assert.deepEqual([result.pass, result.fail, result.skipped], [vectors.length, 0, 0]);
  }
});
