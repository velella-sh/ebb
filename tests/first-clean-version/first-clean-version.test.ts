import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import type { DependencyGraph, DependencyRelease } from "../../src/dependency-graph.js";
import { findFirstCleanVersion } from "../../src/first-clean-version.js";
import { firstCleanVersionTool } from "../../src/mcp/tools/first_clean_version.js";
import { historyGraph } from "./graph.js";

const asOf = "2024-06-01";
const release = (
  version: string,
  requirements: DependencyRelease["requirements"],
  omissions?: [string, string][],
  published: string | null = "2024-01-01",
): DependencyRelease => ({ version, published, requirements, ...(omissions && { omissions }) });
const graph = (packages: Record<string, DependencyRelease[]>): DependencyGraph => ({
  lookup: async () => null,
  releases: async (purl) => packages[purl] ?? [],
});

/** One root release per character: `d` depends directly, `t` transitively, `-` not at all, `?` is undecidable. */
function history(shape: string) {
  const requirements = { d: { old: "*" }, t: { mid: "*" }, "-": {}, "?": null } as const;
  return graph({
    "pkg:npm/root": [...shape].map((kind, index) =>
      release(`${index + 1}.0.0`, requirements[kind as keyof typeof requirements]),
    ),
    "pkg:npm/mid": [release("1.0.0", { old: "*" })],
    "pkg:npm/old": [release("1.0.0", {})],
  });
}

const find = (source: DependencyGraph) =>
  findFirstCleanVersion(source, "pkg:npm/root", { dependency: "pkg:npm/old", asOf });

test("dropped, never dropped, never present and re-added dependencies", async () => {
  for (const [shape, status, firstClean, reintroduced] of [
    ["-dt--", "dropped", "4.0.0", []],
    ["dt", "never-dropped", null, []],
    ["--", "never-present", null, []],
    ["d--d-t", "dropped", "2.0.0", ["4.0.0", "6.0.0"]],
    ["d?-", "unverified", "3.0.0", []],
    ["?d-", "unverified", "3.0.0", []],
    ["d-?", "dropped", "2.0.0", []],
    ["d?", "unknown", null, []],
    ["-?", "unknown", null, []],
  ] as const) {
    const result = await find(history(shape));
    assert.deepEqual(
      [result.status, result.firstClean, result.reintroduced],
      [status, firstClean, [...reintroduced]],
      shape,
    );
  }
});

test("releases are walked in version order up to the cutoff, without prereleases", async () => {
  const result = await find(
    graph({
      "pkg:npm/root": [
        release("10.0.0", {}),
        release("2.0.0", { old: "*" }),
        release("11.0.0-rc.1", {}),
        release("12.0.0", {}, undefined, "2024-07-01"),
      ],
      "pkg:npm/old": [release("1.0.0", {})],
    }),
  );
  assert.deepEqual(
    result.releases.map(({ version, dependency }) => [version, dependency]),
    [
      ["2.0.0", "present"],
      ["10.0.0", "absent"],
    ],
  );
});

test("omitted declarations decide only when they can hide the dependency", async () => {
  for (const [omission, expected] of [
    [["other ^1", "npm-optional"], "absent"],
    [["old ^1", "npm-peer"], "unknown"],
    [["other ^1", "cargo-custom-features"], "unknown"],
  ] as const) {
    const result = await find(graph({ "pkg:npm/root": [release("1.0.0", {}, [[...omission]])] }));
    assert.equal(result.releases[0]!.dependency, expected, omission.join(" "));
  }
  const python = await findFirstCleanVersion(
    graph({
      "pkg:pypi/root": [release("1.0", ['other; extra == "test"']), release("2.0", ["other[socks]"])],
    }),
    "pkg:pypi/root",
    { dependency: "pkg:pypi/old", asOf },
  );
  assert.deepEqual(
    python.releases.map(({ dependency }) => dependency),
    ["absent", "unknown"],
  );
});

test("unanswerable queries say why, and mismatched registries are rejected", async () => {
  assert.equal((await find({ lookup: async () => null })).reason, "history-unavailable");
  assert.equal((await find(graph({}))).reason, "no-recorded-release-at-date");
  await assert.rejects(
    findFirstCleanVersion(graph({}), "pkg:npm/root", { dependency: "pkg:pypi/old", asOf }),
    /share a registry/u,
  );
});

test("the MCP tool reads a local history file and reports a missing one", async () => {
  const directory = mkdtempSync(join(tmpdir(), "ebb-first-clean-"));
  const path = join(directory, "history.idx");
  try {
    writeFileSync(path, await historyGraph());
    const args = { purl: "pkg:npm/root", dependency: "pkg:npm/old", graph: path, as_of: asOf };
    const found = await firstCleanVersionTool.handler(args);
    assert.equal(found.structuredContent?.firstClean, "2.0.0");
    const missing = await firstCleanVersionTool.handler({ ...args, graph: join(directory, "absent.idx") });
    assert.equal(missing.isError, true);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});
