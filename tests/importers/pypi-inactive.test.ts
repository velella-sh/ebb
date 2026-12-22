import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { REGISTRY_V2_SCHEMA_VERSION } from "../../src/registry.js";
import { measurePypiInactive, selectionForPypiObservations } from "../../tools/coverage/pypi-inactive.js";
import { snapshot } from "../../tools/coverage/top-lists.js";
import { capturePypiObservations } from "../../tools/importers/pypi-audit.js";
import { pypiHttpContext } from "../../tools/importers/pypi-http.js";
import { INACTIVE, parsePypiInactive, pypiInactive, pypiJsonUrl } from "../../tools/importers/pypi-inactive.js";
import { simpleUrl } from "../../tools/importers/pypi.js";
import { execute, runImporter } from "../../tools/importers/run.js";
import type { ImporterContext } from "../../tools/importers/types.js";

test("the PyPI coverage CLI replays the published observation snapshot", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "ebb-pypi-coverage-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const output = join(dir, "coverage.json");
  execFileSync(process.execPath, [
    "dist/tools/coverage/pypi-inactive.js",
    "metrics/coverage/pypi-inactive-observations.json",
    output,
  ]);
  assert.equal(await readFile(output, "utf8"), await readFile("metrics/coverage/pypi-inactive.json", "utf8"));
});

const day = "2026-12-05";
const now = new Date(`${day}T12:00:00Z`);
const inert: ImporterContext = {
  now,
  async fetchText(url) {
    throw new Error(`Unexpected ${url}`);
  },
};
const manifest = (name: string, summary: string, classifiers: string[] = []) => ({
  info: { name, version: "2.0", classifiers, summary },
  urls: [{ upload_time_iso_8601: "2025-03-01T04:05:06Z" }, { upload_time_iso_8601: "2025-03-01T02:05:06Z" }],
});

test("replays real metadata for two inactive projects and one active project", async () => {
  const drafts = await execute(pypiInactive(["bleach", "click-plugins", "requests"]), {
    replay: "tests/importers/recordings/pypi-inactive.json",
  });
  assert.deepEqual(
    drafts.rules.map(({ purl }) => purl),
    ["pkg:pypi/bleach", "pkg:pypi/click-plugins"],
  );
  assert.ok(
    drafts.rules.every((rule) => rule.deadline === undefined && rule.confidence === "likely" && rule.confidenceNote),
  );
  assert.equal(drafts.rules[0]?.sources[1]?.url, pypiJsonUrl("bleach"));
});

test("takes upload day and version from the latest metadata and preserves the exact explicit summary", () => {
  for (const summary of [
    "DEPRECATED use package-next instead.",
    "[DEPRECATED] A former tool",
    "Deprecated: use an alternative.",
    "This project is no longer maintained.  Use something else.",
  ]) {
    assert.deepEqual(parsePypiInactive(manifest("onething", summary), "onething"), {
      version: "2.0",
      uploadedAt: "2025-03-01",
      classifier: false,
      notice: summary,
    });
  }
  for (const summary of ["Activity for deprecated libraries", "DEPRECATED-ISH utility", "Deprecated API checker"]) {
    assert.equal(parsePypiInactive(manifest("onething", summary), "onething").notice, undefined);
  }
  assert.equal(parsePypiInactive(manifest("onething", "Description", [INACTIVE]), "onething").classifier, true);
});

test("gives official markers precedence and adds only an explicitly named, verified PyPI successor", async () => {
  const projects = [
    ["replaced", "[DEPRECATED] Use 'package-next' package instead"],
    ["archived", "DEPRECATED: use package-next instead."],
    ["unknown", "DEPRECATED: replaced by missing-package."],
    ["nonspecific", "DEPRECATED: use package-next."],
  ] as const;
  const responses = new Map<string, string>(
    projects.map(([name, summary]) => [pypiJsonUrl(name), JSON.stringify(manifest(name, summary))]),
  );
  for (const [name] of projects) {
    responses.set(
      simpleUrl(name),
      JSON.stringify({ name, "project-status": { status: name === "archived" ? "archived" : "active" } }),
    );
  }
  responses.set(pypiJsonUrl("package-next"), JSON.stringify(manifest("package-next", "")));
  const result = await runImporter(pypiInactive(projects.map(([name]) => name)), {
    now,
    async fetchText(url) {
      if (url === pypiJsonUrl("missing-package")) throw new Error("HTTP 404");
      return responses.get(url) ?? inert.fetchText(url);
    },
  });
  assert.deepEqual(
    result.rules.map(({ purl }) => purl),
    ["pkg:pypi/nonspecific", "pkg:pypi/replaced", "pkg:pypi/unknown"],
  );
  assert.deepEqual(result.rules.find(({ purl }) => purl === "pkg:pypi/replaced")?.replacements, [
    { purl: "pkg:pypi/package-next", name: "package-next", kind: "successor" },
  ]);
  assert.equal(result.rules.filter(({ replacements }) => replacements).length, 1);
  assert.ok(result.notes.some((note) => note.includes('reported "archived"')));
  assert.ok(result.rules.every((rule) => rule.confidence === "tentative" && !rule.deadline));
});

test("persists only compact Simple metadata, reuses ETag on a new run, and backs off a timeout", async (t) => {
  const directory = await mkdtemp(join(tmpdir(), "ebb-pypi-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const url = simpleUrl("name");
  const body = { name: "name", files: [{ url: "not kept" }], "project-status": { status: "archived" } };
  const expected = { name: "name", "project-status": { status: "archived" }, files: [{}] };
  const waits: number[] = [];
  let attempts = 0;
  const first = pypiHttpContext(
    inert,
    directory,
    async () => {
      if (++attempts === 1) throw new DOMException("timeout", "TimeoutError");
      return Response.json(body, { headers: { etag: '"observed"' } });
    },
    async (ms) => {
      waits.push(ms);
    },
  );
  assert.deepEqual(JSON.parse(await first.fetchText(url)), {
    name: "name",
    "project-status": { status: "archived" },
    files: [{}],
  });
  assert.equal(attempts, 2);
  assert.ok(waits.includes(1000));
  const disk = JSON.parse(await readFile(join(directory, "simple-name.json"), "utf8"));
  assert.deepEqual(JSON.parse(disk.body), expected);
  const next = pypiHttpContext(inert, directory, async (_url, init) => {
    assert.equal(new Headers(init?.headers).get("If-None-Match"), '"observed"');
    return new Response(null, { status: 304 });
  });
  assert.deepEqual(JSON.parse(await next.fetchText(url)), expected);
});

test("a server cooldown longer than the retry window suspends the entire scan", async () => {
  const requests: string[] = [];
  const context = pypiHttpContext(inert, undefined, async (url) => {
    requests.push(String(url));
    return new Response("", { status: 429, headers: { "retry-after": "300" } });
  });
  await assert.rejects(runImporter(pypiInactive(["a", "b"]), context), /scan paused.*retry after 300s/u);
  assert.deepEqual(requests, [pypiJsonUrl("a")]);
});

test("counts evidence by provenance, coverage at the latest version, and failures", async () => {
  const list = snapshot(
    "pypi",
    JSON.stringify({ rows: ["bleach", "rsa", "failed"].map((project) => ({ project })) }),
    "https://example.com/pypi.json",
    day,
    day,
    3,
  );
  const drafts = await execute(pypiInactive(["bleach", "click-plugins", "requests"]), {
    replay: "tests/importers/recordings/pypi-inactive.json",
  });
  const result = measurePypiInactive(
    list,
    day,
    [
      { name: "bleach", status: "active", evidence: { version: "6.4.0", classifier: true } },
      { name: "rsa", status: "archived", evidence: { version: "4.9.1", classifier: false } },
      { name: "failed", errors: ["HTTP 503"] },
    ],
    { schemaVersion: REGISTRY_V2_SCHEMA_VERSION, ecosystem: "python", rules: drafts.rules },
  );
  assert.deepEqual(result.totals["inactive-classifier"], { flagged: 1, covered: 1 });
  assert.deepEqual(result.totals.archived, { flagged: 1, covered: 0 });
  assert.deepEqual(
    result.missing.map(({ name }) => name),
    ["rsa"],
  );
  assert.deepEqual(result.failed, [{ name: "failed", reasons: ["HTTP 503"] }]);
});

test("coverage requires the complete pinned selection unless a partial report is explicit", () => {
  const list = snapshot(
    "pypi",
    JSON.stringify({ rows: ["rsa", "bleach"].map((project) => ({ project })) }),
    "https://example.com/pypi.json",
    day,
    day,
    2,
  );
  const registry = { schemaVersion: REGISTRY_V2_SCHEMA_VERSION, ecosystem: "python", rules: [] };
  const observations = [{ name: "bleach", status: "active", evidence: { version: "6.4.0", classifier: true } }];
  assert.throws(() => measurePypiInactive(list, day, observations, registry), /dated observation/u);
  const report = measurePypiInactive(list, day, observations, registry, true);
  assert.equal(report.selected, 2);
  assert.equal(report.checked, 1);
  assert.equal(report.complete, false);
  assert.deepEqual(
    report.missing.map(({ name, rank }) => [name, rank]),
    [["bleach", 2]],
  );
  assert.throws(() => measurePypiInactive(list, day, [{ name: "unknown" }], registry, true), /dated observation/u);
});

test("resumes a paused audit from its last completed project without repeating reads", async (t) => {
  const directory = await mkdtemp(join(tmpdir(), "ebb-pypi-audit-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const file = join(directory, "observations.json");
  const list = snapshot(
    "pypi",
    JSON.stringify({ rows: ["a", "b"].map((project) => ({ project })) }),
    "https://example.com/pypi.json",
    day,
    day,
    2,
  );
  const requested: string[] = [];
  let pause = true;
  const context: ImporterContext = {
    now,
    async fetchText(url) {
      requested.push(url);
      if (pause && url === pypiJsonUrl("b")) throw new Error("PyPI scan paused: HTTP 429.");
      if (url === pypiJsonUrl("a")) return JSON.stringify(manifest("a", ""));
      if (url === pypiJsonUrl("b")) return JSON.stringify(manifest("b", ""));
      return JSON.stringify({ name: url === simpleUrl("a") ? "a" : "b" });
    },
  };
  await assert.rejects(capturePypiObservations(list, context, file), /scan paused/u);
  assert.deepEqual(
    JSON.parse(await readFile(file, "utf8")).observations.map((row: { name: string }) => row.name),
    ["a"],
  );
  await assert.rejects(
    capturePypiObservations({ ...list, sha256: "different" }, context, file),
    /checkpoint does not match/u,
  );
  const checkedBefore = requested.length;
  pause = false;
  await capturePypiObservations(list, context, file);
  assert.deepEqual(requested.slice(checkedBefore), [pypiJsonUrl("b"), simpleUrl("b")]);
  const complete = JSON.parse(await readFile(file, "utf8"));
  assert.deepEqual(await selectionForPypiObservations(complete), list);
});
