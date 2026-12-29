import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { renderPage, summarize } from "../../tools/tree-accuracy/compare.js";
import { cargoRecord, cargoTree, npmTree, sample } from "../../tools/tree-accuracy/harness.js";

const measured = { measuredAt: "2026-12-29T00:00:00Z", commit: null, asOf: "2026-12-28", environment: {} };

test("each difference has one cause and a failed install is not compared", () => {
  const { ecosystems } = summarize({
    ...measured,
    roots: [
      {
        registry: "npm",
        name: "a",
        real: ["a@1", "b@1", "c@2", "d@1", "e@1"],
        ours: ["a@1", "c@3", "f@1"],
        issues: [["npm-peer", "b"]],
      },
      { registry: "npm", name: "g", real: ["g@1", "h@1"], ours: ["g@2"], issues: [] },
      { registry: "npm", name: "i", real: null, ours: [], issues: [], error: "no install" },
      { registry: "pypi", name: "j", real: ["j@1"], ours: ["j@1"], issues: [] },
    ],
  });
  assert.deepEqual(ecosystems.npm!.missingByCause, {
    "root-version": 2,
    "under-another-difference": 2,
    "different-version": 1,
    "npm-peer": 1,
  });
  assert.deepEqual(ecosystems.npm!.extraByCause, { "different-version": 1, "only-in-resolved": 1, "root-version": 1 });
  assert.equal(ecosystems.npm!.compared, 2);
  assert.equal(ecosystems.npm!.recall, 0.1429);
  assert.equal(ecosystems.pypi!.exactRate, 1);
  assert.equal(ecosystems.cargo!.exactRate, null);
});

test("a package below an omission takes its cause, and edges come from the installed tree", () => {
  const { ecosystems } = summarize({
    ...measured,
    roots: [
      {
        registry: "npm",
        name: "a",
        real: ["a@1", "peer@1", "child@1", "grandchild@1"],
        ours: ["a@1"],
        issues: [["npm-peer", "peer"]],
        parents: { "child@1": ["peer@1"], "grandchild@1": ["child@1"], "peer@1": ["a@1"] },
      },
    ],
  });
  assert.deepEqual(ecosystems.npm!.missingByCause, { "npm-peer": 3 });
  assert.deepEqual(
    npmTree({
      "node_modules/a": { version: "1", dependencies: { b: "^1" } },
      "node_modules/a/node_modules/b": { version: "1", peerDependencies: { c: "*" } },
      "node_modules/c": { version: "2" },
    }).edges,
    [
      ["a@1", "b@1"],
      ["b@1", "c@2"],
    ],
  );
  assert.deepEqual(cargoTree("0 root v0.0.0 (/tmp)\n1 a v1.0.0\n2 b v2.0.0 (proc-macro)\n1 c v3.0.0 (*)\n"), {
    real: ["a@1.0.0", "b@2.0.0", "c@3.0.0"],
    edges: [["a@1.0.0", "b@2.0.0"]],
  });
});

test("the sample is spread over the ranking", () => {
  assert.deepEqual(sample(["a", "b", "c", "d", "e", "f"], 3), ["a", "c", "e"]);
  assert.deepEqual(sample(["a"], 3), ["a"]);
});

test("a sparse index line maps like the database dump", () => {
  const dependency = { req: "^1", features: [], default_features: true, target: null };
  const found = cargoRecord(
    "x",
    measured.measuredAt,
    `${JSON.stringify({
      vers: "1.0.0",
      yanked: false,
      pubtime: "2026-01-02T03:04:05Z",
      features: { default: ["on"] },
      features2: { on: ["dep:renamed"] },
      deps: [
        { ...dependency, name: "renamed", package: "real-name", optional: true },
        { ...dependency, name: "off", optional: true },
        { ...dependency, name: "test-only", optional: false, kind: "dev" },
      ],
    })}\n`,
  );
  const { cargo, ...projection } = found.resolution!["1.0.0"]!;
  assert.deepEqual(cargo?.features, { default: ["on"], on: ["dep:renamed"] });
  assert.deepEqual(projection, {
    requirements: { "real-name": "^1" },
    omissions: [["off ^1", "cargo-optional"]],
  });
});

test("the published rates and page follow from the recorded trees", () => {
  const read = (path: string) => readFileSync(path, "utf8");
  const report = summarize(JSON.parse(read("metrics/tree-accuracy/evidence.json")));
  assert.deepEqual(JSON.parse(read("metrics/tree-accuracy/report.json")), report);
  assert.equal(read("docs/tree-accuracy.md"), renderPage(report));
});
