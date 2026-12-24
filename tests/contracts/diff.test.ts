import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { test } from "node:test";
import { diffContract, unannouncedBreaks } from "../../tools/contracts/diff.js";
import { readRegister } from "../../tools/schema-evolution/register.js";

const file = "api/cli.contract.json";
const flag = { type: "boolean", default: false };
const before = { options: { quiet: flag } };

test("adding an optional flag is additive", () => {
  const changes = diffContract(file, before, { options: { quiet: flag, silent: flag } });
  assert.deepEqual(
    changes.map(({ kind, pointer }) => ({ kind, pointer })),
    [{ kind: "additive", pointer: "/options/silent" }],
  );
  assert.deepEqual(unannouncedBreaks(changes, [], new Map(), "0.2.5"), []);
});

test("a breaking removal requires its exact announcement from an earlier release", () => {
  const changes = diffContract(file, before, { options: {} });
  assert.equal(changes.length, 1);
  assert.equal(changes[0]?.kind, "breaking");
  const entry = {
    file,
    pointer: "/options/quiet",
    description: "Remove quiet",
    replacement: "Use silent",
    announcedIn: "0.2.4",
    removeIn: "0.2.5",
  };
  const published = new Map([["0.2.4", [entry]]]);
  assert.deepEqual(unannouncedBreaks(changes, [], new Map(), "0.2.5"), changes);
  assert.deepEqual(unannouncedBreaks(changes, [entry], new Map(), "0.2.5"), changes);
  assert.deepEqual(unannouncedBreaks(changes, [entry], published, "0.2.4"), changes);
  assert.deepEqual(unannouncedBreaks(changes, [{ ...entry, replacement: "Changed" }], published, "0.2.5"), changes);
  assert.deepEqual(unannouncedBreaks(changes, [entry], published, "0.2.5"), []);
});

test("removing an alias and requiring an MCP argument are both breaking", () => {
  assert.equal(diffContract(file, { commands: { replace: {} } }, { commands: {} })[0]?.kind, "breaking");
  const schema = { properties: { input: { type: "string" } } };
  const mcp = (inputSchema: object) => ({ tools: { check: { inputSchema } } });
  const required = diffContract("api/mcp.contract.json", mcp(schema), mcp({ ...schema, required: ["input"] }));
  assert.equal(required[0]?.kind, "breaking");
});

test("the PR and release checks reject a regenerated fixture with an unannounced removed flag", (t) => {
  const cwd = mkdtempSync(join(tmpdir(), "ebb-contract-fixture-"));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const git = (...args: string[]) => execFileSync("git", args, { cwd, encoding: "utf8" });
  const write = (path: string, value: unknown) => writeFileSync(join(cwd, path), JSON.stringify(value));
  git("init", "-q");
  git("config", "user.name", "Contract fixture");
  git("config", "user.email", "fixture@example.test");
  git("config", "commit.gpgsign", "false");
  mkdirSync(join(cwd, "api"));
  mkdirSync(join(cwd, "schemas"));
  write("package.json", { version: "0.2.4" });
  write("schemas/deprecations.json", { entries: [], frozen: [] });
  write(file, before);
  write("api/mcp.contract.json", {});
  write("api/subpaths.contract.json", {});
  git("add", ".");
  git("commit", "-qm", "Publish fixture baseline");
  git("tag", "v0.2.4");
  write("releases.json", ["v0.2.4"]);
  write("package.json", { version: "0.2.5" });
  write(file, { options: {} });

  for (const base of ["HEAD", "--release"]) {
    const result = spawnSync(process.execPath, [resolve("dist/tools/contracts/check.js"), base, "releases.json"], {
      cwd,
      encoding: "utf8",
    });
    assert.equal(result.status, 1, result.stderr);
    assert.match(result.stdout, /breaking, unannounced: api\/cli\.contract\.json#\/options\/quiet/u);
  }
});

test("the v1 announcement covers the v1 identifier only", () => {
  const { contracts } = readRegister(process.cwd());
  const snapshot = (names: object) => ({ names: { "./data-bundle": names } });
  const changes = diffContract(
    "api/subpaths.contract.json",
    snapshot({ DATA_BUNDLE_V1_SCHEMA_VERSION: true, DATA_BUNDLE_V2_SCHEMA_VERSION: true }),
    snapshot({}),
  );
  const entries = contracts ?? [];
  const blocked = unannouncedBreaks(changes, entries, new Map([["0.2.6", entries]]), "0.2.7");
  assert.deepEqual(
    blocked.map(({ pointer }) => pointer),
    ["/names/.~1data-bundle/DATA_BUNDLE_V2_SCHEMA_VERSION"],
  );
});

test("announcing CLI aliases preserves the freeze until the published removal window", () => {
  const entries = ["replace", "sources-of"].map((alias) => ({
    file,
    pointer: "/commands/" + alias,
    description: "CLI alias " + alias,
    replacement: "the canonical command",
    announcedIn: "0.2.7",
    removeIn: "0.4.0",
  }));
  for (const entry of entries) {
    const alias = entry.pointer.slice("/commands/".length);
    const command = { parser: "main" };
    const snapshot = (value: object) => ({ commands: { [alias]: value } });
    const announced = snapshot({ ...command, deprecated: entry });
    assert.equal(diffContract(file, snapshot(command), announced)[0]?.kind, "additive");
    const removal = diffContract(file, announced, { commands: {} });
    const published = new Map([["0.2.7", entries]]);
    assert.equal(unannouncedBreaks(removal, entries, published, "0.3.0").length, 1);
    assert.deepEqual(unannouncedBreaks(removal, entries, published, "0.4.0"), []);
  }
});

test("a waiver covers only its own pointer in its own release", () => {
  const removal = diffContract(file, { commands: { gone: {} } }, { commands: {} });
  const waivers = [{ file, pointer: "/commands/gone", version: "0.3.1", reason: "approved" }];
  assert.deepEqual(unannouncedBreaks(removal, [], new Map(), "0.3.1", waivers), []);
  assert.equal(unannouncedBreaks(removal, [], new Map(), "0.3.2", waivers).length, 1);
});

test("only the 0.3.1 subpath closure skips the announcement", () => {
  const change = { pointer: "/exports/.~1*", kind: "breaking" as const, summary: "Removed" };
  const subpaths = { ...change, file: "api/subpaths.contract.json" };
  const cli = { ...change, file: "api/cli.contract.json" };
  assert.deepEqual(unannouncedBreaks([subpaths, cli], [], new Map(), "0.3.1"), [cli]);
  assert.deepEqual(unannouncedBreaks([subpaths], [], new Map(), "0.3.2"), [subpaths]);
});
