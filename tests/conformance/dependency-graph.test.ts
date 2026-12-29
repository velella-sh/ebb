import assert from "node:assert/strict";
import test from "node:test";
import { openDependencyGraph } from "../../src/index.js";
import { buildDependencyGraph } from "../../tools/release/build-dependency-graph.js";
import { checkResults, replay, vectors } from "./dependency-graph/replay.js";

test("Node reads one dependency block and rejects corrupt or truncated vectors", async () => {
  checkResults(await replay(openDependencyGraph, vectors));
  const corrupt = Buffer.from(vectors.reject[3]!.file, "base64");
  const graph = await openDependencyGraph({
    size: corrupt.length,
    read: async (at, count) => corrupt.subarray(at, at + count),
  });
  assert.deepEqual(await graph.lookup(vectors.queries[0]!.purl, "0.4"), vectors.queries[0]!.answer);
  await assert.rejects(
    openDependencyGraph({ size: corrupt.length, read: async () => new Uint8Array(0) }),
    /short read/u,
  );
});

test("the release writer is deterministic and preserves empty versus missing requirements", async () => {
  const checked = "2026-12-27";
  const records = [
    {
      registry: "npm",
      record: {
        name: "@demo/a",
        checked,
        lines: {
          "0.4": { version: "0.4.2", dependencies: { beta: "~2", alpha: "^1" } },
          "1": { version: "1.1.0", dependencies: {} },
          "2": { version: "2.0.0", dependencies: undefined },
        },
      },
    },
    {
      registry: "nuget",
      record: {
        name: "demo",
        checked,
        lines: { "2": { version: "2.1.0", dependencies: { "net8.0": { Alpha: "[1,2)" } } } },
      },
    },
    {
      registry: "pypi",
      record: { name: "demo", checked, lines: { "3": { version: "3.1", dependencies: ['x>=1; extra == "docs"'] } } },
    },
  ] as const;
  const older = {
    ...records[0],
    record: {
      ...records[0].record,
      checked: "2026-12-26",
      lines: { "1": { version: "1.0.0", dependencies: { old: "*" } } },
    },
  };
  const duplicate = {
    ...records[0],
    record: { ...records[0].record, lines: { "0.4": { version: "0.4.2", dependencies: { alpha: "^1", beta: "~2" } } } },
  };
  async function* packages(reverse = false) {
    yield* reverse ? [duplicate, older, ...[...records].reverse()] : [...records, older, duplicate];
  }
  const { bytes, packages: count, lines } = await buildDependencyGraph(packages(), 80);
  assert.deepEqual((await buildDependencyGraph(packages(true), 80)).bytes, bytes);
  assert.equal(count, 3);
  assert.equal(lines, 4);
  const graph = await openDependencyGraph({
    size: bytes.length,
    read: async (at, count) => bytes.subarray(at, at + count),
  });
  for (const { purl, line, answer } of vectors.queries) assert.deepEqual(await graph.lookup(purl, line), answer);
  assert.deepEqual(await graph.lookup(records[0].record.name, "1"), null);
  assert.deepEqual(await graph.lookup("pkg:npm/%40demo/a", "1"), { version: "1.1.0", requirements: {} });
  assert.equal(await graph.lookup("pkg:npm/%40demo/a", "2"), null);
});

test("a history catalog too large for one block keeps its versions without requirements", async () => {
  const range = "x".repeat(1024 * 1024);
  const versions = [1, 2, 3, 4, 5].map((patch) => `0.0.${patch}`);
  async function* packages() {
    yield {
      registry: "npm" as const,
      record: {
        name: "big",
        checked: "2026-12-29",
        versions: versions.map((version): [string, string] => [version, "2026-12-01"]),
        lines: { "0.0": { version: "0.0.5", dependencies: {} } },
        resolution: Object.fromEntries(versions.map((version) => [version, { requirements: { a: range } }])),
      },
    };
  }
  const { bytes } = await buildDependencyGraph(packages(), 80, true);
  const graph = await openDependencyGraph({
    size: bytes.length,
    read: async (at, count) => bytes.subarray(at, at + count),
  });
  assert.deepEqual(
    await graph.releases!("pkg:npm/big"),
    versions.map((version) => ({ version, published: "2026-12-01", requirements: null })),
  );
});
