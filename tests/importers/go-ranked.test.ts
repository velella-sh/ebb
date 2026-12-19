import { metric } from "../../tools/metrics/header.js";
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { type RegistryV2, validateRegistryV2 } from "../../src/registry.js";
import { versContains } from "../../src/vers.js";
import { hasArchiveReference } from "../../tools/sources/archive-reference.js";
import { goModuleCoverage, type GoObservations } from "../../tools/coverage/go-module-deprecated.js";
import { GO_MODULE_CANDIDATES } from "../../tools/importers/go-2.js";
import { goImporterFor, rankedGoImporter } from "../../tools/importers/go-ranked.js";
import { goModUrl, latestUrl, moduleInfo } from "../../tools/importers/go-mod.js";
import { diffDrafts } from "../../tools/importers/diff.js";
import { runImporter } from "../../tools/importers/run.js";
import { rankGoModules, readGoSelection } from "../../tools/importers/selection/go-top.js";

const observedModules = [
  ...GO_MODULE_CANDIDATES,
  "google.golang.org/grpc",
  "github.com/IBM/sarama",
  "github.com/mattn/go-sqlite3",
];

async function recordedGoDrafts() {
  const responses = new Map<string, string>();
  for (const name of ["go-2", "go-retract"]) {
    const transcript = JSON.parse(await readFile(`tests/importers/recordings/${name}.json`, "utf8")) as {
      responses: { url: string; body: string }[];
    };
    for (const { url, body } of transcript.responses) {
      // Keep the old exact versions for the original six rules and use live recordings for the new examples.
      if (!responses.has(url)) responses.set(url, body);
    }
  }
  return runImporter(goImporterFor(observedModules), {
    now: new Date("2026-12-05"),
    async fetchText(url: string) {
      assert.ok(responses.has(url), url);
      return responses.get(url)!;
    },
  });
}

test("drafts exact official deprecations, validates replacements, and adds only explicit retractions", async () => {
  const drafts = await recordedGoDrafts();
  assert.equal(drafts.rules.length, 9);
  const protobuf = drafts.rules.find((rule) => rule.purl === "pkg:golang/github.com/golang/protobuf")!;
  assert.equal(protobuf.id, "go.module.github.com.golang.protobuf.deprecated");
  assert.equal(protobuf.vers, "vers:golang/*");
  assert.equal(protobuf.event, "deprecated");
  assert.equal(protobuf.replacement, "google.golang.org/protobuf");
  assert.equal(protobuf.replacements?.[0]?.purl, "pkg:golang/google.golang.org/protobuf");
  assert.match(protobuf.summary, /Use the "google\.golang\.org\/protobuf" module instead/);
  assert.equal(protobuf.provenance.importer, "go-2");
  assert.equal(protobuf.provenance.reviewer, "ebb-importer");
  assert.equal(protobuf.provenance.observedAt, "2026-12-05");
  for (const rule of drafts.rules) {
    assert.equal(rule.deadline, undefined);
    assert.deepEqual(rule.noDeadline, {
      reason: "vendor-gives-no-date",
      source: rule.sources[0]!.url,
      checkedAt: drafts.observedAt,
    });
    assert.equal(rule.confidence, "likely");
    assert.equal(rule.singleSource?.reason, "sole-publisher");
    assert.match(rule.confidenceNote ?? "", /author's go\.mod/);
    assert.equal(rule.sources.length, 1);
    assert.match(rule.sources[0]!.url, /^https:\/\/proxy\.golang\.org\/.*\.mod$/u);
  }

  const sarama = drafts.rules.find((rule) => rule.id === "go.module.github.com.ibm.sarama.retracted")!;
  assert.match(sarama.sources[0]!.url, /\/!i!b!m\/sarama\//);
  assert.match(sarama.title, /retracted by its author/);
  assert.ok(versContains(sarama.vers, "v1.32.0"));
  assert.ok(!versContains(sarama.vers, "v1.32.1"));

  const registry = JSON.parse(await readFile("registry/go.json", "utf8")) as RegistryV2;
  const before = JSON.stringify(registry);
  const diff = diffDrafts(drafts, registry);
  assert.equal(diff.added.length, 0);
  assert.equal(diff.changed.length + diff.unchanged.length, 9);
  assert.deepEqual([diff.removed, diff.duplicates], [[], []]);
  assert.equal(JSON.stringify(registry), before);
});

test("counts only observed Go facts and matches exact reviewed ranges offline", async () => {
  const drafts = await recordedGoDrafts();
  const registry = JSON.parse(await readFile("registry/go.json", "utf8")) as RegistryV2;
  const selection = rankGoModules(
    [
      {
        repository: "fixture/fixture",
        branch: "main",
        body: [...observedModules, "example.com/unchecked"].map((module) => `require ${module} v1.2.3`).join("\n"),
      },
    ],
    "2026-12-05",
  );
  const report = goModuleCoverage(selection, { modules: observedModules, drafts }, registry);
  assert.equal(report.selectionSize, 10);
  assert.equal(report.observedModules, 9);
  assert.equal(report.unobservedModules, 1);
  assert.equal(report.deprecatedModules, 6);
  assert.equal(report.deprecatedCovered, 6);
  assert.equal(report.deprecationsWithReplacement, 4);
  assert.equal(report.retractingModules, 3);
  assert.equal(report.retractionsCovered, 3);
  assert.ok(report.evidence.every(({ covered }) => covered));
});

test("ignores deprecation on other directives and rejects modules with a mismatched declared path", async () => {
  assert.equal(moduleInfo("// Deprecated: unrelated\n\nmodule example.com/active")?.deprecated, undefined);
  assert.equal(
    moduleInfo("module example.com/active\n// Deprecated: irrelevant\nrequire example.com/other v1.0.0")?.deprecated,
    undefined,
  );
  const module = "example.com/alias";
  const fake = await runImporter(goImporterFor([module]), {
    now: new Date("2026-12-05"),
    async fetchText(url) {
      if (url === "https://go.dev/ref/mod") return '<h4 id="go-mod-file-module-deprecation">Deprecated:</h4>';
      if (url === latestUrl(module)) return '{"Version":"v1.0.0"}';
      assert.equal(url, goModUrl(module, "v1.0.0"));
      return "// Deprecated: original name only.\nmodule example.com/original\n";
    },
  });
  assert.deepEqual(fake.rules, []);
  assert.deepEqual(fake.observedPurls, []);
  assert.match(fake.notes[0]!, /declares example\.com\/original/);
});

test("the real egoscale module drafts both its deprecation and its version-scoped retraction", async () => {
  const { responses } = JSON.parse(await readFile("tests/importers/recordings/go-retract.json", "utf8")) as {
    responses: { url: string; body: string }[];
  };
  const path = "github.com/exoscale/egoscale";
  const drafts = await runImporter(goImporterFor([path]), {
    now: new Date("2026-12-05"),
    async fetchText(url) {
      if (url === "https://go.dev/ref/mod") return '<h4 id="go-mod-file-module-deprecation">Deprecated:</h4>';
      const response = responses.find((row) => row.url === url);
      assert.ok(response, url);
      return response.body;
    },
  });
  assert.equal(drafts.rules.length, 2);
  assert.equal(drafts.rules[0]?.replacements?.[0]?.purl, "pkg:golang/github.com/exoscale/egoscale/v3");
  const rule = drafts.rules[1]!;
  assert.match(rule.summary, /Published accidentally/);
  assert.ok(versContains(rule.vers, "v1.19.0"));
  assert.ok(versContains(rule.vers, "v1.19.1"));
  assert.ok(!versContains(rule.vers, "v1.19.2"));
});

test("a changed policy page fails closed instead of guessing deprecations", async () => {
  const result = await runImporter(goImporterFor(GO_MODULE_CANDIDATES), {
    now: new Date("2026-12-05"),
    fetchText: async () => "<html>reference moved</html>",
  });
  assert.deepEqual(result.rules, []);
  assert.deepEqual(result.notes, [
    "The Go module reference no longer describes module deprecation comments; no drafts were produced.",
  ]);
});

test("the opt-in importer requires a complete ranking before reading any module", async (t) => {
  const directory = await mkdtemp(join(tmpdir(), "ebb-go-ranked-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const partial = join(directory, "partial.json");
  await writeFile(partial, JSON.stringify(rankGoModules([], "2026-12-05")));
  await assert.rejects(rankedGoImporter(partial), /must contain all 3000 modules/);
  const importer = await rankedGoImporter("tools/importers/selection/go-top.json");
  assert.equal(importer.id, "go-2");
  const calls: string[] = [];
  const result = await importer.import({
    now: new Date("2026-12-01"),
    async fetchText(url) {
      calls.push(url);
      return "reference changed";
    },
  });
  assert.deepEqual(calls, ["https://go.dev/ref/mod"]);
  assert.deepEqual(result.rules, []);
  assert.match(result.notes[0]!, /no drafts/);
});

test("archived ranked Go drafts preserve exact retraction boundaries and pending review", async () => {
  const draft = JSON.parse(await readFile("tests/fixtures/importer-reviews/go-ranked-review-sample.json", "utf8"));
  const registry = validateRegistryV2({ schemaVersion: "ebb.registry.v2", ecosystem: "go", rules: draft.rules });
  assert.equal(registry.rules.length, 5);
  for (const rule of registry.rules) {
    assert.equal(rule.provenance.reviewer, "ebb-importer");
    assert.equal(rule.confidence, "likely");
    assert.equal(rule.deadline, undefined);
    assert.ok(rule.sources.every((source) => hasArchiveReference(source.archiveUrl, source.archivedAt)));
  }
  const sqlite = registry.rules.find(({ id }) => id === "go.module.github.com.mattn.go.sqlite3.retracted")!;
  assert.ok(versContains(sqlite.vers, "v2.0.7+incompatible"));
  assert.ok(!versContains(sqlite.vers, "v2.0.8+incompatible"));
  const tea = registry.rules.find(({ id }) => id === "go.module.github.com.charmbracelet.bubbletea.deprecated")!;
  assert.equal(tea.replacements?.[0]?.purl, "pkg:golang/charm.land/bubbletea/v2");
});

test("the published Go rules cover every ranked claim in the committed census", async () => {
  const coverage = "metrics/coverage/go-module-deprecated";
  const observations = JSON.parse(await readFile(`${coverage}-observations.json`, "utf8")) as GoObservations;
  const registry = validateRegistryV2(await readFile("registry/go.json", "utf8"));
  const report = goModuleCoverage(await readGoSelection(), observations, registry);
  assert.deepEqual(metric(report), JSON.parse(await readFile(`${coverage}.json`, "utf8")));
  assert.equal(report.deprecatedCovered, report.deprecatedModules);
  assert.equal(report.retractionsCovered, report.retractingModules);
  assert.equal(diffDrafts(observations.drafts, registry).added.length, 0);
});
