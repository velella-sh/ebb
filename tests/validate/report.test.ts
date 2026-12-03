import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { test } from "node:test";
import { validationReport } from "../../src/validate/report.js";

test("validation report snapshots cover all formats on success and failure", () => {
  const file = "sample.json";
  const diagnostic = {
    file,
    line: 5,
    id: "ELF-DECLARATION-02",
    pointer: "/lines/0/versions",
    message: "invalid range",
  };
  assert.equal(validationReport("text", file, []), "Valid: sample.json\n");
  assert.equal(validationReport("github", file, []), "Valid: sample.json\n");
  assert.equal(
    validationReport("json", file, []),
    `{
  "valid": true,
  "file": "sample.json",
  "diagnostics": []
}
`,
  );
  assert.equal(
    validationReport("text", file, [diagnostic]),
    "sample.json:5: [ELF-DECLARATION-02] /lines/0/versions invalid range\n",
  );
  assert.equal(
    validationReport("github", file, [diagnostic]),
    "::error file=sample.json,line=5::[ELF-DECLARATION-02] /lines/0/versions invalid range\n",
  );
  assert.equal(
    validationReport("json", file, [diagnostic]),
    `{
  "valid": false,
  "file": "sample.json",
  "diagnostics": [
    {
      "file": "sample.json",
      "line": 5,
      "id": "ELF-DECLARATION-02",
      "pointer": "/lines/0/versions",
      "message": "invalid range"
    }
  ]
}
`,
  );
  assert.equal(
    validationReport("github", "unused", [{ ...diagnostic, file: "colon:,%\n.json", message: "%\r\n::error::" }]),
    "::error file=colon%3A%2C%25%0A.json,line=5::[ELF-DECLARATION-02] /lines/0/versions %25%0D%0A::error::\n",
  );
});

test("the CLI validates, reports invalid lines, and returns usage failures in a clean project", async (t) => {
  const directory = await mkdtemp(join(tmpdir(), "ebb-validate-cli-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const bin = resolve("dist/src/bin.js");
  const run = (...args: string[]) =>
    spawnSync(process.execPath, [bin, "validate", ...args], { cwd: directory, encoding: "utf8" });
  const valid = await readFile("examples/declaration/standalone/lifecycle.json", "utf8");
  await writeFile(join(directory, "lifecycle.json"), valid);
  assert.equal(run().status, 0);
  assert.equal(run("--kind", "document").status, 2);
  assert.equal(run("--format", "bad").status, 2);
  assert.equal(run("--kind", "bad").status, 2);
  assert.equal(run("--help").status, 0);
  await writeFile(join(directory, "lifecycle.json"), valid.replace("2026-01-15", "2026-02-29"));
  const broken = run("--format", "github");
  assert.equal(broken.status, 1, broken.stderr);
  assert.equal(
    broken.stdout,
    "::error file=lifecycle.json,line=13::[ELF-DECLARATION-02] /lines/0/endOfActiveSupport use a real UTC calendar date\n",
  );

  await writeFile(join(directory, "lifecycle.json"), '{\n  "component": "example",\n  ]\n}');
  const malformed = run("--format", "json");
  assert.equal(malformed.status, 1);
  assert.equal(JSON.parse(malformed.stdout).diagnostics[0].line, 3);

  await writeFile(join(directory, "lifecycle.json"), '{\n  "component":\n  undefined\n}');
  assert.equal(JSON.parse(run("--format", "json").stdout).diagnostics[0].line, 3);

  await writeFile(join(directory, "pyproject.toml"), "[tool.lifecycle]\nlines = []\n");
  const python = run("pyproject.toml", "--format", "json");
  assert.equal(python.status, 1);
  assert.equal(JSON.parse(python.stdout).diagnostics[0].line, 2);
});
