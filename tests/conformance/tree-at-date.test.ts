import assert from "node:assert/strict";
import test from "node:test";
import {
  type DependencyGraph,
  type DependencyRelease,
  openDependencyGraph,
  resolveTreeAtDate,
} from "../../src/index.js";
import { cargoResolution, type CargoDependency, type PackageRecord } from "../../tools/importers/registry-crawl.js";
import { buildDependencyGraph } from "../../tools/release/build-dependency-graph.js";
import { semverRange } from "../../src/dependency-tree/semver-range.js";

const before = "2024-01-01";
const cutoff = "2024-02-01";
const after = "2024-02-02";

const npm: PackageRecord = {
  name: "root",
  checked: after,
  versions: [
    ["1.0.0", before],
    ["1.1.0", after],
    ["2.0.0", after],
  ],
  lines: {
    "1": { version: "1.1.0", dependencies: {} },
    "2": { version: "2.0.0", dependencies: {} },
  },
  resolution: {
    "1.0.0": {
      requirements: { zed: "^1", alias: "npm:thing@2", "@demo/a": "1.0 - 1.1", missing: "2.x" },
      omissions: [
        ["maybe *", "npm-optional"],
        ["peer *", "npm-peer"],
      ],
    },
    "1.1.0": { requirements: {} },
    "2.0.0": { requirements: {} },
  },
};

const scoped: PackageRecord = {
  name: "@demo/a",
  checked: after,
  versions: [
    ["1.1.4", "2024-02-02T00:30:00+01:00"],
    ["1.1.5", null],
    ["1.1.6", cutoff, true],
  ],
  lines: { "1": { version: "1.1.4", dependencies: { root: "^1", zed: "^2" } } },
  resolution: { "1.1.4": { requirements: { root: "^1", zed: "^2" } } },
};

const zed: PackageRecord = {
  name: "zed",
  checked: after,
  versions: [
    ["1.8.0", before],
    ["2.4.0", before],
    ["2.5.0", after],
  ],
  lines: { "1": { version: "1.8.0", dependencies: {} }, "2": { version: "2.5.0", dependencies: {} } },
  resolution: { "1.8.0": { requirements: {} }, "2.4.0": { requirements: {} }, "2.5.0": { requirements: {} } },
};

async function npmGraph(reverse = false) {
  async function* records() {
    for (const record of reverse ? [zed, scoped, npm] : [npm, scoped, zed]) yield { registry: "npm" as const, record };
  }
  const { bytes } = await buildDependencyGraph(records(), 150, true);
  return openDependencyGraph({ size: bytes.length, read: async (start, size) => bytes.subarray(start, start + size) });
}

test("npm resolves recorded versions on the inclusive UTC cutoff and reports missing, cycles and unsupported declarations", async () => {
  const graph = await npmGraph();
  const result = await resolveTreeAtDate(graph, "pkg:npm/root", { asOf: cutoff });
  assert.deepEqual(result, await resolveTreeAtDate(await npmGraph(true), "pkg:npm/root", { asOf: cutoff }));
  assert.equal(result.root?.version, "1.0.0");
  assert.deepEqual(
    result.root?.dependencies.map(({ purl, version, dependencies }) => [
      purl,
      version,
      dependencies.map((node) => node.version),
    ]),
    [
      ["pkg:npm/%40demo/a", "1.1.4", ["2.4.0"]],
      ["pkg:npm/zed", "1.8.0", []],
    ],
  );
  assert.equal(result.root?.dependencies[0]?.published, cutoff);
  assert.deepEqual(
    result.issues.map(({ reason }) => reason),
    [
      "npm-optional",
      "npm-peer",
      "publication-date-unavailable",
      "cycle",
      "unsupported-requirement",
      "no-recorded-release-at-date",
    ],
  );
  assert.equal(result.issues.find(({ reason }) => reason === "cycle")?.path.length, 2);
  assert.equal((await resolveTreeAtDate(graph, "pkg:npm/root", { asOf: after, range: "1.x" })).root?.version, "1.1.0");
  assert.deepEqual(await graph.lookup("pkg:npm/root", "1"), { version: "1.1.0", requirements: {} });
});

test("explicit depth, node and declaration limits produce a bounded tree", async () => {
  const graph = await npmGraph();
  const depth = await resolveTreeAtDate(graph, "pkg:npm/root", { asOf: cutoff, maxDepth: 0 });
  assert.deepEqual(depth.root?.dependencies, []);
  assert.ok(depth.issues.some(({ reason }) => reason === "depth-limit"));

  const nodes = await resolveTreeAtDate(graph, "pkg:npm/root", { asOf: cutoff, maxNodes: 1 });
  assert.deepEqual(nodes.root?.dependencies, []);
  assert.ok(nodes.issues.some(({ reason }) => reason === "node-limit"));

  const declarations = await resolveTreeAtDate(graph, "pkg:npm/root", { asOf: cutoff, maxRequirements: 1 });
  assert.deepEqual(
    declarations.issues.map(({ reason }) => reason),
    ["npm-optional", "requirement-limit"],
  );
  await assert.rejects(resolveTreeAtDate(graph, "pkg:npm/root", { asOf: "2024-02-30" }), /UTC day/u);
});

function release(
  version: string,
  requirements: DependencyRelease["requirements"],
  published = before,
): DependencyRelease {
  return { version, published, requirements };
}

function fixture(packages: Record<string, DependencyRelease[]>): DependencyGraph {
  return { lookup: async () => null, releases: async (purl) => packages[purl] ?? [] };
}

test("PyPI applies PEP 440, normalized names and explicit compound markers", async () => {
  const graph = fixture({
    "pkg:pypi/root": [
      release("1.0", [
        'Dep_Name (~=1.2,!=1.3.*); python_version >= "3.11" and (sys_platform == "linux" or os_name == "nt")',
        'Never; python_version < "3" and os_name == "nt"',
        'Unknown; os_name == "nt"',
        "Extra[dev]>=1",
        "Direct @ https://example.test/asset",
        "Candidate>=2.0rc1",
        "Missing>=1",
      ]),
    ],
    "pkg:pypi/dep-name": [release("1.8", []), release("1.9", [], after), release("1.9rc1", []), release("1.3.8", [])],
    "pkg:pypi/candidate": [release("2.0rc2", []), release("2.0", [], after)],
    "pkg:pypi/missing": [release("1.0", null)],
  });
  const result = await resolveTreeAtDate(graph, "pkg:pypi/root", {
    asOf: cutoff,
    pythonEnvironment: { python_version: "3.11", sys_platform: "linux" },
  });
  assert.deepEqual(
    result.root?.dependencies.map(({ purl, version }) => [purl, version]),
    [
      ["pkg:pypi/candidate", "2.0rc2"],
      ["pkg:pypi/dep-name", "1.8"],
      ["pkg:pypi/missing", "1.0"],
    ],
  );
  assert.deepEqual(
    result.issues.map(({ reason }) => reason),
    ["unsupported-requirement", "python-extra", "requirements-unavailable", "python-marker-unavailable"],
  );
});

test("release range vectors cover npm and Cargo dialect differences", () => {
  const vectors = [
    [false, "^0.2.3 || ~1.2.0", "0.3.0", false],
    [false, "^0.2.3 || ~1.2.0", "1.2.5", true],
    [false, "^0.0", "0.0.9", true],
    [false, "1.2.3 - 2.3", "2.3.9", true],
    [false, "1.2.3 - 2.3", "2.4.0", false],
    [false, "<=1.x", "1.99.0", true],
    [false, ">=1.2.3-beta <2", "1.2.3-beta.1", true],
    [false, ">=1.2.3-beta <2", "1.2.4-beta.1", false],
    [false, "1.2.3", "1.4.0", false],
    [false, "~> 1.2.3", "1.2.5", true],
    [true, "1.2.3", "1.4.0", true],
    [true, "0.2, <0.3", "0.2.10", true],
    [true, ">1.2", "1.2.10", false],
    [true, ">=1.0.0-alpha, <2", "1.0.0-alpha.2", true],
    [true, "1.2.*", "1.3.0", false],
    [true, "1.x", "1.3.0", true],
    [true, "1, >=1.0.0-beta", "1.0.0-beta", true],
    [true, "^1, >=2.0.0-beta", "2.0.0-beta", false],
    [true, ">=1.2, >=1.2.0-beta", "1.2.0-beta", false],
    [true, "=1.2", "1.2.10", true],
    [true, "~1.2", "1.2.10", true],
    [true, "*", "1.2.10-beta", false],
  ] as const;
  for (const [cargo, range, version, expected] of vectors)
    assert.equal(semverRange(range, cargo)?.(version), expected, `${cargo ? "Cargo" : "npm"} ${range} ${version}`);
  assert.equal(semverRange("latest", false), undefined);
  assert.equal(semverRange("^1 || ^2", true), undefined);
});

test("Cargo resolves default-runtime dependencies and reports unsupported feature and target edges", async () => {
  const graph = fixture({
    "pkg:cargo/root": [
      {
        ...release("1.1.0", { dep: "0.2, >=0.2.2" }),
        omissions: [
          ["windows 1", "cargo-target"],
          ["feature 1", "cargo-custom-features"],
        ],
      },
    ],
    "pkg:cargo/dep": [release("0.3.0", {}), release("0.2.4", {}, after), release("0.2.3", {}), release("0.2.1", {})],
  });
  const result = await resolveTreeAtDate(graph, "pkg:cargo/root", { asOf: cutoff });
  assert.deepEqual(
    result.root?.dependencies.map(({ version }) => version),
    ["0.2.3"],
  );
  assert.deepEqual(
    result.issues.map(({ reason }) => reason),
    ["cargo-custom-features", "cargo-target"],
  );
});

test("a legacy graph without a release catalog reports the missing capability", async () => {
  const result = await resolveTreeAtDate({ lookup: async () => null }, "pkg:npm/root", { asOf: cutoff });
  assert.equal(result.root, null);
  assert.equal(result.issues[0]?.reason, "history-unavailable");
});

test("a repeated release is expanded once and counts once against the node limit", async () => {
  const names = Array.from({ length: 20 }, (_, index) => `p${index}`);
  const graph = fixture({
    "pkg:npm/root": [release("1.0.0", Object.fromEntries(names.map((name) => [name, "^1"])))],
    ...Object.fromEntries(names.map((name) => [`pkg:npm/${name}`, [release("1.0.0", { shared: "^1" })]])),
    "pkg:npm/shared": [release("1.0.0", { leaf: "^1" })],
    "pkg:npm/leaf": [release("1.0.0", {})],
  });
  const result = await resolveTreeAtDate(graph, "pkg:npm/root", { asOf: cutoff, maxNodes: 23 });
  assert.deepEqual(result.issues, []);
  const shared = result.root!.dependencies.map((node) => node.dependencies[0]!);
  assert.equal(shared.length, 20);
  assert.equal(shared.filter((node) => node.repeated).length, 19);
  assert.ok(shared.every((node) => (node.repeated ? !node.dependencies.length : node.dependencies.length === 1)));
});

test("a shallower occurrence is expanded again when the depth limit cut it", async () => {
  const graph = fixture({
    "pkg:npm/root": [release("1.0.0", { a: "^1", z: "^1" })],
    "pkg:npm/a": [release("1.0.0", { z: "^1" })],
    "pkg:npm/z": [release("1.0.0", { leaf: "^1" })],
    "pkg:npm/leaf": [release("1.0.0", {})],
  });
  const result = await resolveTreeAtDate(graph, "pkg:npm/root", { asOf: cutoff, maxDepth: 2 });
  const direct = result.root!.dependencies[1]!;
  assert.equal(direct.repeated, undefined);
  assert.equal(direct.dependencies[0]?.purl, "pkg:npm/leaf");
});

test("Cargo requested features activate optional dependencies through a built graph", async () => {
  const dependency = (name: string, extra: Partial<CargoDependency> = {}): CargoDependency => ({
    name,
    range: "^1",
    activationName: name,
    optional: false,
    target: false,
    defaultFeatures: true,
    features: [],
    ...extra,
  });
  const crate = (
    name: string,
    features: Record<string, string[]> = {},
    dependencies: CargoDependency[] = [],
  ): PackageRecord => ({
    name,
    checked: after,
    versions: [["1.0.0", before]],
    lines: { "1": { version: "1.0.0", dependencies: {} } },
    resolution: { "1.0.0": cargoResolution(features, dependencies) },
  });
  const records = [
    crate("root", {}, [
      dependency("first", { defaultFeatures: false }),
      dependency("second", { features: ["extra", "forward"] }),
    ]),
    crate("second", { forward: ["first/named", "weak?/unused"] }, [dependency("first", { defaultFeatures: false })]),
    crate("first", { default: ["dep:by-default"], extra: ["dep:added"], named: ["other"], idle: [] }, [
      dependency("by-default", { optional: true }),
      dependency("added", { optional: true }),
      dependency("other", { optional: true }),
    ]),
    crate("by-default"),
    crate("added"),
    crate("other"),
  ];
  const { bytes } = await buildDependencyGraph(
    (async function* () {
      for (const record of records) yield { registry: "crates" as const, record };
    })(),
    undefined,
    true,
  );
  const graph = await openDependencyGraph({
    size: bytes.length,
    read: async (start, size) => bytes.subarray(start, start + size),
  });
  const result = await resolveTreeAtDate(graph, "pkg:cargo/root", { asOf: cutoff });
  const [first, second] = result.root!.dependencies;
  assert.deepEqual(first!.dependencies, []);
  // `second` requests `named` on its own edge to `first`, which is expanded again with it.
  assert.equal(second!.dependencies[0]!.repeated, undefined);
  assert.deepEqual(
    second!.dependencies[0]!.dependencies.map((node) => node.purl),
    ["pkg:cargo/other"],
  );
  assert.ok(!JSON.stringify(result.root).includes("by-default"));
  assert.ok(!JSON.stringify(result.root).includes("added"));
});
