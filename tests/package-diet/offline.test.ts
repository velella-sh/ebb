import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { test } from "node:test";
import { checkAll } from "../../src/index.js";
import { readCases } from "../../tools/rules/rule-cases.js";
import { packageTarball } from "../package-tarball.js";

const npm = process.platform === "win32" ? "npm.cmd" : "npm";
const denyNetwork = `
import { Socket } from "node:net";
function deny() { throw new Error("offline package check attempted network access"); }
Socket.prototype.connect = deny;
globalThis.fetch = deny;
`;

test("the tarball runs the CLI, MCP self-test, and all checkAll cases offline", async () => {
  const cases = [...(await readCases(process.cwd())).values()].flat();
  assert.ok(cases.length > 100);
  const items = cases.map(({ purl, version }) => ({ purl, version }));
  const root = mkdtempSync(join(tmpdir(), "ebb-package-offline-"));
  const baseline = process.env.EBB_PACKAGE_BASELINE;
  try {
    function run(tarball: string, app: string, compareCli = false): string {
      writeFileSync(join(app, "package.json"), '{"private":true,"type":"module"}');
      writeFileSync(join(app, "deny-network.mjs"), denyNetwork);
      writeFileSync(join(app, "cases.json"), JSON.stringify(items));
      const env = { ...process.env, EBB_DATA_DIR: join(app, "data") };
      execFileSync(npm, ["install", "--offline", "--ignore-scripts", "--no-audit", "--no-fund", tarball], {
        cwd: app,
        env,
      });
      const bin = join("node_modules", "@velella", "ebb", "dist", "src", "bin.js");
      const node = (...args: string[]) =>
        execFileSync(process.execPath, ["--import", "./deny-network.mjs", ...args], {
          cwd: app,
          encoding: "utf8",
          maxBuffer: 8 * 1024 * 1024,
          env,
        });
      const check = JSON.parse(node(bin, "check", "pkg:npm/request@2.88.2", "--fail-on", "never", "--json"));
      assert.equal(check.status, "deprecated");
      if (compareCli) {
        const argv = ["check", "pkg:npm/request@2.88.2", "--fail-on", "never", "--as-of", "2026-12-05", "--no-color"];
        const text = node(bin, ...argv);
        assert.equal(text, node(resolve("dist/src/bin.js"), ...argv));
        assert.match(text, /https:\/\/velella\.sh\/ebb\/rules\/npm-package-request-deprecated\//u);

        node(
          "--input-type=module",
          "-e",
          `
            import assert from "node:assert/strict";
            import { check } from "@velella/ebb";
            const options = { asOf: "2026-12-05" };
            const postgres = check("pkg:docker/library/postgres", "12.5", options).matches;
            const kubernetes = check("pkg:generic/kubernetes", "1.27.3", options).matches;
            assert.deepEqual([...new Set(postgres.map(({ date }) => date))], ["2024-11-21"]);
            assert.deepEqual([...new Set(kubernetes.map(({ date }) => date))], ["2024-07-16"]);
          `,
        );
        const versions = node(bin, "versions", "pkg:docker/library/postgres", "--as-of", "2026-12-05");
        assert.match(versions, /^12\.x\s+ended\s+2024-11-21\b/mu);
      }
      assert.match(node(bin, "mcp", "--self-test"), /ebb mcp self-test ok/);
      return node(
        "--input-type=module",
        "-e",
        'import { checkAll } from "@velella/ebb"; import items from "./cases.json" with { type: "json" }; process.stdout.write(JSON.stringify(checkAll(items)));',
      );
    }
    const tarball = packageTarball(process.cwd(), root);
    const actual = JSON.parse(run(tarball, mkdtempSync(join(root, "candidate-")), true));
    assert.deepEqual(actual, checkAll(items));
    if (baseline) assert.deepEqual(actual, JSON.parse(run(resolve(baseline), mkdtempSync(join(root, "baseline-")))));
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
