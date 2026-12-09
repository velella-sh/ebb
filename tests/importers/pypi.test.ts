import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { test } from "node:test";

import type { RegistryV2 } from "../../src/registry.js";
import { diffDrafts } from "../../tools/importers/diff.js";
import { PYPI_CANDIDATES, rankedPypiImporter } from "../../tools/importers/pypi-candidates.js";
import { normalizeProject, PYPI_NAME, pypiStatus, pypiStatusImporter, simpleUrl } from "../../tools/importers/pypi.js";
import { INACTIVE, pypiJsonUrl } from "../../tools/importers/pypi-inactive.js";
import { scanCheckpoint } from "../../tools/importers/scan-checkpoint.js";
import { execute, runImporter } from "../../tools/importers/run.js";
import { ImporterError } from "../../tools/importers/types.js";
import type { ImporterContext } from "../../tools/importers/types.js";

const recording = resolve("tests/importers/recordings/pypi-status.json");
const ACCEPT = "application/vnd.pypi.simple.v1+json";

type Status = { status?: string; reason?: string } | undefined;

function pypi(
  statuses: Record<string, Status | Error | "missing">,
  defaultStatus: Status = { status: "active" },
): ImporterContext {
  return {
    now: new Date("2026-10-15T12:00:00Z"),
    async fetchText(url, options) {
      assert.equal(options?.accept, ACCEPT, "the JSON simple API must be requested explicitly");
      const name = candidateFor(url);
      const status = name in statuses ? statuses[name] : defaultStatus;
      if (status === "missing") throw new ImporterError(`GET ${url} failed: HTTP 404`);
      if (status instanceof Error) throw status;
      return JSON.stringify({
        meta: { "api-version": "1.4" },
        name: normalizeProject(name),
        files: [],
        ...(status ? { "project-status": status } : {}),
      });
    },
  };
}

const candidateFor = (url: string) => PYPI_CANDIDATES.find((name) => simpleUrl(name) === url) ?? url;

test("drafts a rule for each archived project in the recorded PyPI responses", async () => {
  const drafts = await execute(pypiStatusImporter, { replay: recording });
  assert.deepEqual(
    drafts.rules.map((rule) => rule.id),
    [
      "python.package.argparse.archived",
      "python.package.enum.archived",
      "python.package.google-cloud.archived",
      "python.package.pathlib.archived",
      "python.package.pil.archived",
      "python.package.typing.archived",
    ],
  );
  const typing = drafts.rules.find((rule) => rule.id === "python.package.typing.archived")!;
  assert.equal(typing.purl, "pkg:pypi/typing");
  assert.equal(typing.vers, "vers:pypi/*");
  assert.equal(typing.event, "end-of-life");
  assert.equal(typing.severity, "medium");
  assert.equal(typing.title, "typing is archived on PyPI");
  assert.equal(
    typing.summary,
    "PyPI marks typing as archived: the project does not expect to be updated in the future.",
  );
  assert.deepEqual(typing["x-python"], { kind: "package", package: "typing" });
  assert.deepEqual(
    typing.sources.map((source) => source.url),
    [
      "https://pypi.org/project/typing/",
      "https://pypi.org/simple/typing/",
      "https://packaging.python.org/specifications/project-status-markers/",
    ],
  );
  assert.deepEqual(drafts.notes, []);
});

test("keeps the project name as published in the detector hint but normalizes everything else", async () => {
  const { rules } = await execute(pypiStatusImporter, { replay: recording });
  const pil = rules.find((rule) => rule["x-python"]?.package === "PIL")!;
  assert.equal(pil.id, "python.package.pil.archived");
  assert.equal(pil.purl, "pkg:pypi/pil");
  assert.equal(pil.title, "PIL is archived on PyPI");
  assert.equal(simpleUrl("Zope.Interface_X"), "https://pypi.org/simple/zope-interface-x/");
  assert.equal(normalizeProject("A__b..C--d"), "a-b-c-d");
});

test("maps each status in the specification to a lifecycle event", async () => {
  const result = await runImporter(
    pypiStatusImporter,
    pypi({
      argparse: { status: "archived", reason: "Part of the standard library since Python 2.7 and 3.2." },
      enum: { status: "deprecated" },
      "google-cloud": { status: "quarantined", reason: "Contained   malware\nupload." },
    }),
  );
  const byProject = Object.fromEntries(result.rules.map((rule) => [rule["x-python"]?.package, rule]));
  assert.deepEqual([byProject.argparse!.event, byProject.argparse!.severity], ["end-of-life", "medium"]);
  assert.match(
    byProject.argparse!.summary,
    /does not expect to be updated in the future\. Reason given: "Part of the standard library since Python 2\.7 and 3\.2\."$/,
  );
  assert.deepEqual(
    [byProject.enum!.event, byProject.enum!.severity, byProject.enum!.id],
    ["deprecated", "medium", "python.package.enum.deprecated"],
  );
  assert.match(byProject.enum!.summary, /considered obsolete and may have been superseded by another project\.$/);
  assert.deepEqual(
    [byProject["google-cloud"]!.event, byProject["google-cloud"]!.severity, byProject["google-cloud"]!.id],
    ["removed", "critical", "python.package.google-cloud.quarantined"],
  );
  assert.match(
    byProject["google-cloud"]!.summary,
    /generally unsafe for use, and the index no longer offers its files\. Reason given: "Contained malware upload\."$/,
  );
});

test("active projects produce no rule and are listed so they can be removed from the candidates", async () => {
  const result = await runImporter(pypiStatusImporter, pypi({ typing: { status: "archived" } }));
  assert.deepEqual(
    result.rules.map((rule) => rule.id),
    ["python.package.typing.archived"],
  );
  assert.equal(result.notes.length, 1);
  assert.match(
    result.notes[0]!,
    /^Active, so no rule \(remove them from PYPI_CANDIDATES if they stay active\): PIL, argparse, enum, google-cloud, pathlib\.$/,
  );
});

test("says so when PyPI reports no status, or one this importer does not know", async () => {
  const result = await runImporter(
    pypiStatusImporter,
    pypi({ typing: undefined, enum: { status: "yanked" }, pathlib: { status: "archived" } }),
  );
  assert.deepEqual(
    result.rules.map((rule) => rule.id),
    ["python.package.pathlib.archived"],
  );
  assert.ok(result.notes.includes('Skipped enum: unknown project status "yanked".'));
  assert.ok(result.notes.includes("PyPI reported no project status for: typing."));
});

test("removed projects and exhausted requests are reported without dropping other projects", async () => {
  const result = await runImporter(pypiStatusImporter, pypi({ typing: "missing" }));
  assert.ok(result.notes.includes("Skipped typing: not found on PyPI."));
  const partial = await runImporter(
    pypiStatusImporter,
    pypi({ typing: new ImporterError("GET x failed: HTTP 503"), pathlib: { status: "archived" } }),
  );
  assert.ok(partial.notes.includes("Skipped typing: GET x failed: HTTP 503"));
  assert.deepEqual(
    partial.rules.map(({ purl }) => purl),
    ["pkg:pypi/pathlib"],
  );
});

test("a very long reason is shortened", async () => {
  const reason = "x".repeat(500);
  const [rule] = (await runImporter(pypiStatusImporter, pypi({ typing: { status: "archived", reason } }))).rules;
  assert.ok(rule!.summary.includes(`${"x".repeat(199)}…"`));
  assert.ok(rule!.summary.length < 400);
});

test("the candidate list holds valid, sorted projects with distinct normalized names", () => {
  assert.deepEqual([...PYPI_CANDIDATES], [...PYPI_CANDIDATES].sort());
  for (const name of PYPI_CANDIDATES) assert.match(name, PYPI_NAME, name);
  assert.equal(new Set(PYPI_CANDIDATES.map(normalizeProject)).size, PYPI_CANDIDATES.length);
  for (const name of ["", "-x", "x-", "has space", "a/b"]) assert.doesNotMatch(name, PYPI_NAME, name);
});

test("the recording agrees with the reviewed PyPI claims and identifies the replaced PIL citations", async () => {
  const existing = JSON.parse(await readFile(resolve("registry/python.json"), "utf8")) as RegistryV2;
  const diff = diffDrafts(await execute(pypiStatusImporter, { replay: recording }), existing);
  assert.equal(diff.added.length, 0);
  assert.equal(diff.unchanged.length, 5);
  assert.deepEqual([diff.removed, diff.duplicates], [[], []]);
  assert.equal(diff.changed.length, 1);
  const [pil] = diff.changed;
  assert.equal(pil?.id, "python.package.pil.archived");
  assert.deepEqual([pil?.dates, pil?.fields], [[], []]);
  assert.deepEqual(
    pil?.sources?.retitled.map(({ url }) => url),
    ["https://pypi.org/simple/pil/"],
  );
  const reviewed = existing.rules.find(({ id }) => id === pil?.id);
  assert.deepEqual(
    reviewed?.sources.map(({ url }) => url),
    ["https://pypi.org/simple/pil/"],
  );
});

test("a response that is not JSON is reported with its URL", async () => {
  const drafts = await runImporter(pypiStatusImporter, {
    now: new Date("2026-10-15T12:00:00Z"),
    fetchText: async () => "<html>",
  });
  assert.match(drafts.notes[0]!, /https:\/\/pypi\.org\/simple\/pil\/.*not valid JSON/u);
});

test("follows base-install requirements transitively and can resume both PyPI importers", async () => {
  const folder = await mkdtemp(join(tmpdir(), "ebb-ranked-pypi-"));
  const projects: Record<string, string[]> = {
    example: [
      "Dependency_One >= 1",
      "test-only; extra == 'test'",
      "docs-only; extra == 'docs'",
      "old-python; python_version < '3.11'",
      "new-python; python_version >= '3.14' and os_name == 'nt'",
      "old-or-extra; python_full_version < '3.11.0' or extra != ''",
      "new-patch; python_full_version >= '3.14.20'",
    ],
    "dependency-one": ["transitive", "example"],
  };
  const accessed = new Set<string>();
  const live: ImporterContext = {
    now: new Date("2026-12-09T12:00:00Z"),
    async fetchText(url) {
      accessed.add(url);
      const name = url.split("/")[4]!;
      if (url.includes("/pypi/")) {
        return JSON.stringify({
          info: {
            name,
            version: "1.0",
            requires_dist: projects[name],
            classifiers: name === "transitive" ? [INACTIVE] : [],
          },
        });
      }
      return JSON.stringify({ name, "project-status": { status: name === "dependency-one" ? "archived" : "active" } });
    },
  };
  try {
    for (const id of ["pypi-inactive", "pypi-status"] as const) {
      const importer = await rankedPypiImporter(id, ["example"]);
      const paused = await scanCheckpoint(live, folder, id, 4);
      await assert.rejects(runImporter(importer, paused), /request cap/);
      const resumed = await runImporter(importer, await scanCheckpoint(live, folder, id, 100));
      assert.deepEqual(resumed, await runImporter(importer, live));
      assert.deepEqual(resumed.dependencyParents, {
        "dependency-one": "example",
        "new-python": "example",
        "new-patch": "example",
        transitive: "dependency-one",
      });
      assert.deepEqual(
        resumed.rules.map(({ purl }) => purl),
        [id === "pypi-inactive" ? "pkg:pypi/transitive" : "pkg:pypi/dependency-one"],
      );
    }
    for (const project of ["test-only", "docs-only", "old-python", "old-or-extra"]) {
      assert.equal(accessed.has(pypiJsonUrl(project)), false);
    }
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
});

test("ranked scan checkpoints replay PyPI 404s and retry transient failures", async () => {
  const directory = await mkdtemp(join(tmpdir(), "ebb-scan-missing-"));
  const missing = simpleUrl("missing");
  const throttled = simpleUrl("throttled");
  let paused = true;
  const requested: string[] = [];
  const live: ImporterContext = {
    now: new Date("2026-12-09T12:00:00Z"),
    async fetchText(url) {
      requested.push(url);
      if (url === missing) throw new ImporterError("GET project failed: HTTP 404");
      if (paused) throw new ImporterError("GET project failed: HTTP 429");
      return JSON.stringify({ name: "throttled", "project-status": { status: "archived" } });
    },
  };
  try {
    const importer = pypiStatus(["missing", "throttled"]);
    await assert.rejects(
      runImporter(importer, await scanCheckpoint(live, directory, "fixture", 5)),
      /paused: .*HTTP 429/,
    );
    paused = false;
    const resumed = await runImporter(importer, await scanCheckpoint(live, directory, "fixture", 5));
    assert.deepEqual(requested, [missing, throttled, throttled]);
    assert.deepEqual(
      resumed.rules.map(({ purl }) => purl),
      ["pkg:pypi/throttled"],
    );
    assert.ok(resumed.notes.includes("Skipped missing: not found on PyPI."));
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
