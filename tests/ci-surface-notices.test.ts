import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, it } from "node:test";
import { runAction } from "../action/main.js";
import { runCli } from "../src/cli.js";
import { CI_MIGRATION_GUIDE } from "../src/cli/ci-notices.js";

const root = resolve(".");
const register = JSON.parse(readFileSync(resolve(root, "schemas/deprecations.json"), "utf8")) as {
  surfaces: { id: string; kind: string; guide: string; announcedIn: string; removeIn: string }[];
};
const guide = readFileSync(resolve(root, "docs/ci-surface-migration.md"), "utf8");
const sbom = resolve(root, "examples/pre-commit/sbom-fail.json");

function cli(args: string[], env: Record<string, string | undefined> = {}) {
  let stdout = "";
  let stderr = "";
  const saved = process.env.PRE_COMMIT;
  if (env.PRE_COMMIT === undefined) delete process.env.PRE_COMMIT;
  else process.env.PRE_COMMIT = env.PRE_COMMIT;
  return runCli(args, {
    stdin: (async function* () {})(),
    stdout: { write: (chunk: string) => ((stdout += chunk), true) },
    stderr: { write: (chunk: string) => ((stderr += chunk), true) },
  }).then((code) => {
    if (saved === undefined) delete process.env.PRE_COMMIT;
    else process.env.PRE_COMMIT = saved;
    return { code, stdout, stderr };
  });
}

function action(failOn: string | undefined) {
  let stdout = "";
  const code = runAction(
    { INPUT_PURLS: "pkg:npm/request@2.88.2", ...(failOn === undefined ? {} : { INPUT_FAIL_ON: failOn }) },
    { stdout: { write: (chunk: string) => ((stdout += chunk), true) }, stderr: { write: () => true } } as never,
  );
  return { code, stdout };
}

describe("CI surface deprecation notices", () => {
  it("registers the three surfaces with the documented window and a live guide anchor", () => {
    const ci = register.surfaces.filter(({ kind }) => kind !== "data-bundle");
    assert.deepEqual(ci.map(({ id }) => id).sort(), ["action-fail-on", "pre-commit-hook", "xeol-replacement-workflow"]);
    for (const surface of ci) {
      assert.equal([surface.announcedIn, surface.removeIn].join(" "), "0.2.4 0.4.0");
      assert.ok(surface.guide.startsWith(CI_MIGRATION_GUIDE), surface.id);
      assert.match(guide, new RegExp(`^\\| .*\\(#${surface.guide.split("#")[1]}\\)`, "m"), surface.id);
    }
    assert.match(guide, /^permalink: \/ci-surface-migration\/$/m);
  });

  it("warns on the Action fail-on input and keeps its verdict", () => {
    const set = action("deprecated");
    assert.equal(set.code, 1);
    assert.ok(set.stdout.includes(`::warning title=Ebb fail-on Deprecated::`));
    assert.ok(set.stdout.includes(`${CI_MIGRATION_GUIDE}#github-action-fail-on`));

    const unset = action(undefined);
    assert.equal(unset.code, 1);
    assert.ok(!unset.stdout.includes("Ebb fail-on Deprecated"));
    assert.equal(action("none").code, 0);
  });

  it("warns from the pre-commit hook without changing output or exit code", async () => {
    const args = ["check-all", sbom, "--fail-on", "end-of-life"];
    const plain = await cli(args);
    const hook = await cli(args, { PRE_COMMIT: "1" });
    assert.equal(plain.stderr, "");
    assert.match(hook.stderr, /pre-commit hooks are deprecated/);
    assert.ok(hook.stderr.includes(`${CI_MIGRATION_GUIDE}#pre-commit-hooks`));
    assert.equal(hook.code, plain.code);
    assert.equal(hook.stdout, plain.stdout);
  });

  it("warns on xeol-json output and keeps the payload", async () => {
    const xeol = await cli(["check-all", sbom, "--format", "xeol-json"]);
    const json = await cli(["check-all", sbom, "--format", "json"]);
    assert.ok(xeol.stderr.includes(`${CI_MIGRATION_GUIDE}#xeol-replacement-workflow`));
    assert.equal(json.stderr, "");
    assert.doesNotThrow(() => JSON.parse(xeol.stdout));
    assert.ok(!xeol.stdout.includes("Notice:"));
  });
});
