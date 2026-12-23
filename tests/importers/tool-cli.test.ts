import assert from "node:assert/strict";
import { cp, mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, it } from "node:test";
import { execFileSync } from "node:child_process";
import { modelSources } from "../../tools/importers/ai-models.js";
import { documentKey } from "../../tools/vendor-drift/propose.js";
import { dateLocators, type Locators } from "../../tools/vendor-drift/locator.js";
import { cli, sandbox } from "./sandbox.js";

describe("maintenance command lines", () => {
  it("sends every vendor page that no longer carries its dates to review", async () => {
    const directory = await sandbox();
    const locators = JSON.parse(await readFile("tools/vendor-drift/locators.json", "utf8")) as Locators;
    await mkdir(join(directory, "pages"));
    const dated = dateLocators(locators);
    const policies = Object.values(dated)
      .flat()
      .flatMap((item) => (item.kind === "text-near" && item.policySource ? [item.policySource] : []));
    const sources = [...Object.keys(dated), ...policies, ...Object.values(modelSources).map(({ url }) => url)];
    for (const source of sources)
      await writeFile(join(directory, "pages", `${documentKey(source)}.txt`), "<p>The page was rewritten.</p>");
    const scanned = await cli(directory, "vendor-drift/scan", ["--fixtures", "pages", "--out", "scan.json"]);
    assert.equal(scanned.code, 0, scanned.stderr);
    const { results } = JSON.parse(await readFile(join(directory, "scan.json"), "utf8")) as {
      results: { result: string }[];
    };
    assert.ok(results.length > 0);
    assert.ok(results.some(({ result }) => result === "review"));
  });

  it("asks for review when no vendor page can be read", async () => {
    const directory = await sandbox();
    const scanned = await cli(directory, "vendor-drift/scan", ["--out", "scan.json"]);
    assert.equal(scanned.code, 0, scanned.stderr);
    const { results } = JSON.parse(await readFile(join(directory, "scan.json"), "utf8")) as {
      results: { errors: string[] }[];
    };
    assert.ok(results.some(({ errors }) => errors.some((error) => error.startsWith("Cannot verify source"))));
  });

  it("regenerates the committed incremental update vectors byte for byte", async () => {
    const directory = await sandbox();
    const path = "conformance/vectors/incremental-data-updates.json";
    await cp(path, join(directory, path));
    const written = await cli(directory, "conformance/incremental-data-updates", ["--write"]);
    assert.equal(written.code, 0, written.stderr);
    assert.deepEqual(
      JSON.parse(await readFile(join(directory, path), "utf8")),
      JSON.parse(await readFile(path, "utf8")),
    );
  });

  it("renders the committed depth review from its recorded totals", async () => {
    const directory = await sandbox();
    await mkdir(join(directory, "docs"));
    const rendered = await cli(directory, "release/depth-review");
    assert.equal(rendered.code, 0, rendered.stderr);
    assert.equal(
      await readFile(join(directory, "docs/depth-review.md"), "utf8"),
      await readFile("docs/depth-review.md", "utf8"),
    );
  });

  it("reports reviewed maintenance evidence and replays it into the registries unchanged", async () => {
    const directory = await sandbox();
    const capture = "importer-evidence/unmaintained/2026-12-20.json";
    await cp(capture, join(directory, "capture.json"));
    const args = ["--capture", "capture.json", "--catalog", "tools/coverage/endoflife-products.json"];
    const printed = await cli(directory, "importers/unmaintained", args);
    assert.equal(JSON.parse(printed.stdout).schemaVersion, "ebb.coverage.unmaintained.v1", printed.stderr);
    const before = await readFile("registry/python.json", "utf8");
    const written = await cli(directory, "importers/unmaintained", [...args, "--write"]);
    assert.equal(written.code, 0, written.stderr);
    assert.equal(await readFile(join(directory, "registry/python.json"), "utf8"), before);
    const missing = await cli(directory, "importers/unmaintained");
    assert.match(missing.stderr, /--capture and --catalog are required/u);
  });

  const candidate = "6edd7425ad883deaf73f6b44a72577c25398ad94";
  const known = (ref: string) => {
    try {
      execFileSync("git", ["rev-parse", "--verify", `${ref}^{commit}`], { stdio: "ignore" });
      return true;
    } catch {
      return false;
    }
  };
  // A shallow clone has neither the candidate commit nor the release tags.
  it("rebuilds the depth review totals from history", { skip: !known(candidate) || !known("v0.2.3") }, async () => {
    const directory = await sandbox();
    await mkdir(join(directory, "docs"));
    const baseline = JSON.parse(
      execFileSync("git", ["show", `${candidate}:metrics/coverage/successors.json`], { encoding: "utf8" }),
    ).baseline.commit as string;
    const mainCI = { commit: baseline, node24CheckStepSeconds: 60 };
    await writeFile(
      join(directory, "asset.json"),
      JSON.stringify({ acceptance: [{ key: "tests-tidy-6", ok: true, detail: JSON.stringify({ mainCI }) }] }),
    );
    const rebuilt = await cli(directory, "release/depth-review", ["--replay", "asset.json"]);
    assert.equal(rebuilt.code, 0, rebuilt.stderr);
    assert.match(await readFile(join(directory, "docs/depth-review.md"), "utf8"), /All 1 acceptance checks passed/u);
  });
});

describe("importer runner flags", { concurrency: 4 }, () => {
  for (const id of [
    "debian-support-depth",
    "npm-version-depth",
    "pypi-yanked",
    "python-compatibility",
    "nuget-version-history",
  ])
    it(`${id} replays through the generic runner with its default selection`, async () => {
      const directory = await sandbox();
      const recording = `tests/importers/recordings/${id}/recording.json`;
      const run = await cli(directory, "importers/run", [id, "--replay", recording, "--out", "drafts.json"]);
      assert.equal(run.code, 0, run.stderr);
    });

  it("keeps version history state between runs and refuses flags for other importers", async () => {
    const directory = await sandbox();
    const state = await cli(directory, "importers/run", [
      "nuget-version-history",
      "--nuget-version-history-state",
      "s.json",
    ]);
    assert.notEqual(state.code, 0);
    for (const flag of [
      "--nuget-version-history-state",
      "--debian-support-depth-selection",
      "--npm-version-depth-selection",
      "--pypi-yanked-selection",
      "--python-compatibility-selection",
      "--gate-website",
    ]) {
      const refused = await cli(directory, "importers/run", ["nodejs-schedule", flag, "x"]);
      assert.match(refused.stderr, /only supported by/u, flag);
    }
  });
});
