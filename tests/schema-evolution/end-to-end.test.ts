import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { repository } from "./repository.js";

const cli = fileURLToPath(new URL("../../tools/schema-evolution/check.js", import.meta.url));
const file = "schemas/example.schema.json";
const registry = "schemas/deprecations.json";
const { EBB_SCHEMA_PR_BASE: _prBase, ...environment } = process.env;
const run = (cwd: string, prBase?: string) =>
  spawnSync(process.execPath, [cli], {
    cwd,
    encoding: "utf8",
    env: prBase === undefined ? environment : { ...environment, EBB_SCHEMA_PR_BASE: prBase },
  });

const fixtures = JSON.parse(readFileSync("tests/schema-evolution/fixtures/changes.json", "utf8")) as {
  name: string;
  class: string;
  pointer: string;
  before: unknown;
  after: unknown;
}[];

for (const fixture of fixtures) {
  test(`CLI detects when a schema ${fixture.name}`, (t) => {
    const repo = repository(t);
    repo.write(file, fixture.before);
    repo.tag("1.0.0");
    repo.write(file, fixture.after);
    const result = run(repo.path);
    assert.equal(result.status, fixture.class === "breaking" || fixture.class === "unknown" ? 1 : 0, result.stderr);
    assert.ok(result.stdout.includes(`[${fixture.class}] "${file}"#${fixture.pointer}:`), result.stdout);
  });
}

test("permits an exact published deprecation only from its earliest removal version", (t) => {
  const repo = repository(t);
  const before = { type: "object", additionalProperties: false, properties: { hint: { type: "string" } } };
  const after = { ...before, properties: {} };
  const entry = {
    schema: file,
    pointer: "/properties/hint",
    description: "Old text field",
    replacement: "message",
    announcedIn: "1.1.0",
    removeIn: "2.0.0",
  };
  repo.write(file, before);
  repo.tag("1.0.0");
  repo.write(registry, { entries: [entry], frozen: [] });
  repo.write("package.json", { version: "2.0.0" });
  repo.write(file, after);
  let result = run(repo.path);
  assert.equal(result.status, 1);
  assert.match(result.stdout, /earlier stable release/u);

  repo.write(file, before);
  repo.tag("1.1.0");
  repo.write(file, after);
  repo.write("package.json", { version: "2.0.0-rc.1" });
  result = run(repo.path);
  assert.equal(result.status, 1);
  assert.match(result.stdout, /Earliest announced removal is 2.0.0/u);

  repo.write("package.json", { version: "2.0.0" });
  repo.write(registry, { entries: [{ ...entry, replacement: "unpublished" }], frozen: [] });
  result = run(repo.path);
  assert.equal(result.status, 1);
  assert.match(result.stdout, /not published unchanged/u);

  repo.write(registry, { entries: [entry], frozen: [] });
  result = run(repo.path);
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /\[breaking\].*\/properties\/hint/u);
});

test("PR gate reports existing release drift and rejects further restrictions at the same pointer", (t) => {
  const repo = repository(t);
  repo.write(file, { type: "string", minLength: 1 });
  repo.tag("1.0.0");
  repo.write(file, { type: "string", minLength: 2 });
  repo.git("add", ".");
  repo.git("commit", "-qm", "Historical tightening");
  const prBase = repo.git("rev-parse", "HEAD");
  let result = run(repo.path, prBase);
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /already on the PR base/u);

  repo.write(file, { type: "string", minLength: 3 });
  result = run(repo.path, prBase);
  assert.equal(result.status, 1);
  assert.match(result.stdout, /Announce a deprecation.*\/minLength/u);
});

test("protects frozen file bytes, filenames and register scopes", (t) => {
  const repo = repository(t);
  const path = "schemas/lifecycle/frozen.json";
  const frozen = ["schemas/lifecycle/"];
  repo.write(path, { type: "string" });
  repo.write(registry, { entries: [], frozen });
  repo.tag("1.0.0");
  writeFileSync(join(repo.path, path), '{\n  "type": "string"\n}\n');
  repo.write("schemas/lifecycle/new.json", true);
  repo.write(registry, { entries: [], frozen: [] });
  const result = run(repo.path);
  assert.equal(result.status, 1);
  assert.match(result.stdout, /Frozen scope removed/u);
  assert.match(result.stdout, /frozen\.json.*Frozen schema bytes changed/u);
  assert.match(result.stdout, /new\.json.*Frozen schema bytes changed/u);
});

test("PR gate protects a frozen scope before it appears in a package tag", (t) => {
  const repo = repository(t);
  const path = "schemas/lifecycle/frozen.json";
  repo.write(file, true);
  repo.tag("1.0.0");
  repo.write(path, { type: "string" });
  repo.write(registry, { entries: [], frozen: ["schemas/lifecycle/"] });
  repo.git("add", ".");
  repo.git("commit", "-qm", "Freeze the published specification");
  const prBase = repo.git("rev-parse", "HEAD");
  repo.write(path, { type: ["string", "number"] });
  const result = run(repo.path, prBase);
  assert.equal(result.status, 1);
  assert.match(result.stdout, /frozen\.json.*Frozen schema bytes changed/u);
});

test("the published v1 retirement allows only announced schema removals from 0.2.7", (t) => {
  const repo = repository(t);
  const bundle = "schemas/data-bundle.v1.schema.json";
  const rule = "schemas/rule.v1.schema.json";
  repo.write(registry, JSON.parse(readFileSync(registry, "utf8")));
  for (const path of [bundle, rule, file]) repo.write(path, { type: "object" });
  const lifecycle = "schemas/lifecycle/bundle-manifest.schema.json";
  const manifest = (versions: string[]) => ({
    $defs: { manifest: { properties: { schemaVersion: { enum: versions } } } },
  });
  repo.write(lifecycle, manifest(["ebb.data-bundle.v1", "ebb.data-bundle.v2"]));
  repo.tag("0.2.6");
  repo.write(lifecycle, manifest(["ebb.data-bundle.v2"]));
  for (const path of [bundle, rule]) unlinkSync(join(repo.path, path));
  repo.write("package.json", { version: "0.2.7-rc.1" });
  assert.match(run(repo.path).stdout, /Earliest announced removal is 0.2.7/);
  repo.write("package.json", { version: "0.2.7" });
  const accepted = run(repo.path);
  assert.equal(accepted.status, 0, accepted.stdout + accepted.stderr);
  repo.write(rule, false);
  assert.match(run(repo.path).stdout, /whole-file retirement/);
  unlinkSync(join(repo.path, rule));
  unlinkSync(join(repo.path, file));
  const rejected = run(repo.path);
  assert.equal(rejected.status, 1);
  assert.match(rejected.stdout, /Announce a deprecation.*example.schema.json/);
});
