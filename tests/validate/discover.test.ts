import assert from "node:assert/strict";
import { mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { declarationSchemaId } from "../../src/validate/declaration.js";
import { discover } from "../../src/validate/discover.js";
import { standaloneValidators } from "../../src/validate/issues.js";

const { validateDeclaration } = await standaloneValidators();
const embedded = { lines: [{ versions: "vers:npm/*", endOfSupport: "2026-03-01" }] };
const standalone = { $schema: declarationSchemaId, component: "pkg:npm/%40example/tool", ...embedded };
const manifest = { name: "@example/tool", lifecycle: embedded };

test("discovery finds all supported declaration forms", async () => {
  for (const format of ["standalone", "npm", "pypi"]) {
    const path = `examples/declaration/${format}`;
    const { diagnostics } = await discover(join(process.cwd(), path), true, process.cwd(), validateDeclaration);
    assert.deepEqual(diagnostics, [], format);
  }
});

test("discovery prefers the root, checks conflicts, and validates local manifest references", async (t) => {
  const directory = await mkdtemp(join(tmpdir(), "ebb-discover-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const root = join(directory, "lifecycle.json");
  const packageJson = join(directory, "package.json");
  const file = (path: string, value: unknown) => writeFile(path, JSON.stringify(value, null, 2));
  const check = () => discover(directory, true, directory, validateDeclaration);

  assert.equal((await check()).diagnostics[0]?.id, "ELF-DECLARATION-05");
  await file(root, standalone);
  await file(packageJson, manifest);
  assert.deepEqual(await check(), { file: "lifecycle.json", diagnostics: [] });
  await file(packageJson, { ...manifest, lifecycle: "./lifecycle.json" });
  assert.deepEqual(await check(), { file: "lifecycle.json", diagnostics: [] });

  await file(packageJson, { ...manifest, lifecycle: { ...embedded, policy: "https://example.test" } });
  assert.deepEqual((await check()).diagnostics, [
    {
      file: "package.json",
      line: 3,
      pointer: "/lifecycle",
      id: "ELF-DECLARATION-05",
      message: "declaration conflicts with lifecycle.json",
    },
  ]);

  await file(packageJson, { ...manifest, lifecycle: "./absent.json" });
  assert.equal((await check()).diagnostics[0]?.id, "ELF-DECLARATION-05");
  await file(packageJson, { ...manifest, lifecycle: "../outside.json" });
  assert.equal((await check()).diagnostics[0]?.id, "ELF-DECLARATION-04");

  const outside = await mkdtemp(join(tmpdir(), "ebb-discover-outside-"));
  t.after(() => rm(outside, { recursive: true, force: true }));
  await file(join(outside, "lifecycle.json"), standalone);
  await symlink(join(outside, "lifecycle.json"), join(directory, "escaping.json"));
  await file(packageJson, { ...manifest, lifecycle: "escaping.json" });
  assert.equal((await check()).diagnostics[0]?.id, "ELF-DECLARATION-04");

  await file(packageJson, { name: "unrelated", lifecycle: "./lifecycle.json" });
  assert.equal((await check()).diagnostics[0]?.id, "ELF-DECLARATION-04");
  await file(packageJson, {
    ...manifest,
    lifecycle: { lines: [{ ...embedded.lines[0], endOfSupport: "2026-02-29" }] },
  });
  const errors = (await check()).diagnostics;
  assert.equal(errors[0]?.pointer, "/lifecycle/lines/0/endOfSupport");
  assert.equal(errors[0]?.line, 7);
});

test("a Python project name normalizes separator runs before comparison with the root", async (t) => {
  const directory = await mkdtemp(join(tmpdir(), "ebb-discover-pypi-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  await writeFile(
    join(directory, "lifecycle.json"),
    JSON.stringify({
      $schema: declarationSchemaId,
      component: "pkg:pypi/example-tool",
      cle: "https://example.test/cle",
    }),
  );
  await writeFile(
    join(directory, "pyproject.toml"),
    '[project]\nname = "Example_.-Tool"\n[tool.lifecycle]\ncle = "https://example.test/cle"\n',
  );
  assert.deepEqual(await discover(directory, true, directory, validateDeclaration), {
    file: "lifecycle.json",
    diagnostics: [],
  });
});
