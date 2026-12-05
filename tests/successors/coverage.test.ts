import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { oldSource, rule } from "../coverage-report/fixture.js";

test("strict successor coverage rejects missing evidence in a registry fixture", () => {
  const directory = mkdtempSync(join(tmpdir(), "ebb-successor-coverage-"));
  const file = join(directory, "nodejs.json");
  const tool = fileURLToPath(new URL("../../tools/successors-audit.js", import.meta.url));
  const invoke = () =>
    spawnSync(process.execPath, [tool, "--registry", directory, "--json", "--require-complete"], { encoding: "utf8" });
  try {
    writeFileSync(file, JSON.stringify({ rules: [rule("unresolved", { replacement: "Legacy prose" })] }));
    const rejected = invoke();
    assert.equal(rejected.status, 1, rejected.stderr);
    assert.deepEqual(JSON.parse(rejected.stdout).missing, [{ ecosystem: "nodejs", ruleId: "unresolved" }]);

    writeFileSync(
      file,
      JSON.stringify({
        rules: [
          { ...rule("explicit"), noSuccessor: { reason: "vendor-names-none", source: oldSource } },
          rule("structured", { replacements: [{ purl: "pkg:npm/demo", name: "Demo", kind: "successor" }] }),
        ],
      }),
    );
    const accepted = invoke();
    assert.equal(accepted.status, 0, accepted.stderr);
    assert.deepEqual(JSON.parse(accepted.stdout).missing, []);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});
