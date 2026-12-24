import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import test from "node:test";
import { exportCle } from "../src/export/cle.js";
import { rule } from "./fixtures/lifecycle-rule.js";
import { exportOpenEoX } from "../tools/static-api/openeox.js";
import { packageTarball } from "./package-tarball.js";

const npmCmd = process.platform === "win32" ? "npm.cmd" : "npm";

const consumer = `
import { readFileSync } from "node:fs";
import { readCle } from "@velella/ebb/sbom";
import { readOpenEox } from "@velella/ebb/sbom";
const options = { source: "https://example.test/doc.json", asOf: "2026-01-01" };
const out = {};
for (const [name, read] of [["cle", readCle], ["openeox", readOpenEox]]) {
  const text = readFileSync(name + ".json", "utf8");
  const doc = read(text, options);
  let error;
  try { read(JSON.stringify({ ...JSON.parse(text), identifier: "not-a-purl" }), options); } catch (e) { error = { name: e.name, issues: e.issues }; }
  out[name] = {
    rules: doc.rules.length,
    inside: doc.check("pkg:npm/example", "1.5.0").status,
    outside: doc.check("pkg:npm/example", "2.0.0").status,
    error,
  };
}
console.log(JSON.stringify(out));
`;

test("a clean consumer round-trips CLE and OpenEoX documents exported by Ebb from the packed package", () => {
  const root = mkdtempSync(join(tmpdir(), "ebb-packed-lifecycle-"));
  try {
    const tarball = packageTarball(resolve("."), root);
    const app = join(root, "app");
    mkdirSync(app, { recursive: true });
    writeFileSync(
      join(app, "package.json"),
      JSON.stringify({ name: "lifecycle-consumer", private: true, type: "module" }),
    );
    execFileSync(npmCmd, ["install", "--prefer-offline", "--no-audit", "--no-fund", tarball], {
      cwd: app,
      stdio: "pipe",
    });
    writeFileSync(join(app, "cle.json"), JSON.stringify(exportCle([rule]).documents[0]));
    writeFileSync(join(app, "openeox.json"), JSON.stringify(exportOpenEoX(rule.purl, [rule])));
    writeFileSync(join(app, "consumer.mjs"), consumer);
    const stdout = execFileSync(process.execPath, ["consumer.mjs"], {
      cwd: app,
      encoding: "utf8",
      env: { ...process.env, EBB_OFFLINE: "1" },
    });
    const result = JSON.parse(stdout) as Record<
      string,
      { rules: number; inside: string; outside: string; error: { name: string; issues: { pointer: string }[] } }
    >;
    for (const name of ["cle", "openeox"]) {
      const got = result[name]!;
      assert.equal(got.rules, 1, name);
      assert.equal(got.inside, "end-of-life", name);
      assert.equal(got.outside, "ok", name);
      assert.equal(got.error.name, "LifecycleDocumentError", name);
      assert.equal(got.error.issues[0]?.pointer, "/identifier", name);
    }

    for (const file of ["export-cle.mjs", "bom.json"]) copyFileSync(resolve("examples/cle", file), join(app, file));
    const example = execFileSync(process.execPath, ["export-cle.mjs", "bom.json"], { cwd: app, encoding: "utf8" });
    assert.match(example, /^Wrote 2 CLE documents to cle\./);
    assert.match(example, /pkg:pypi\/django 5\.2\.0: (?!no matching)/);
    assert.match(example, /pkg:npm\/left-pad 1\.3\.0: no matching CLE event/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
