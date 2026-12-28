import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import test from "node:test";
import { build } from "esbuild";
import { chromium } from "playwright";
import { type LineDependencies, openDependencyGraph } from "../../src/index.js";
import { buildDependencyGraph } from "../../tools/release/build-dependency-graph.js";

const vectors = JSON.parse(readFileSync("tests/conformance/dependency-graph/vectors.json", "utf8")) as {
  files: { name: string; file: string }[];
  queries: { purl: string; line: string; answer: LineDependencies | null }[];
  reject: { name: string; file: string; purl: string; line: string }[];
};

// This helper runs against the public exports in both Node and Chromium.
async function replay(open: typeof openDependencyGraph, { files, queries, reject }: typeof vectors) {
  function source(file: string) {
    const blob = new Blob([Uint8Array.from(atob(file), (char) => char.charCodeAt(0))]);
    const reads: [number, number][] = [];
    return {
      reads,
      size: blob.size,
      async read(offset: number, length: number) {
        reads.push([offset, length]);
        return new Uint8Array(await blob.slice(offset, offset + length).arrayBuffer());
      },
    };
  }
  const valid = [];
  for (const { file } of files) {
    const input = source(file);
    const graph = await open(input);
    let at = input.reads.length;
    const opened = input.reads.slice();
    const results = [];
    for (const { purl, line } of queries) {
      const answer = (await graph.lookup(purl, line)) ?? null;
      results.push({ answer, reads: input.reads.slice(at) });
      at = input.reads.length;
    }
    valid.push({ opened, results, size: input.size });
  }
  const failures = [];
  for (const { file, purl, line } of reject) {
    const input = source(file);
    try {
      await (await open(input)).lookup(purl, line);
      failures.push({ error: "", reads: input.reads });
    } catch (error) {
      failures.push({ error: String(error), reads: input.reads });
    }
  }
  return { valid, failures };
}

function checkResults({ valid, failures }: Awaited<ReturnType<typeof replay>>) {
  for (const { opened, results, size } of valid) {
    assert.equal(opened.length, 2);
    assert.deepEqual(opened[0], [0, 16]);
    assert.equal(opened[1]![0], 16);
    assert.deepEqual(
      results.map(({ answer }) => answer),
      vectors.queries.map(({ answer }) => answer),
    );
    for (const { reads } of results.slice(0, 3)) {
      assert.equal(reads.length, 1);
      const [offset, length] = reads[0]!;
      assert.ok(offset >= 16 + opened[1]![1]);
      assert.ok(16 + opened[1]![1] + length < size);
    }
    assert.deepEqual(results.at(-1)?.reads, []);
  }
  for (const [at, { error }] of failures.entries())
    assert.match(error, /Invalid dependency graph/u, vectors.reject[at]!.name);
  assert.deepEqual(
    failures.slice(0, 3).map(({ reads }) => reads.length),
    [0, 1, 2],
  );
}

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

test("Chromium reads and rejects the same vectors from Blob byte ranges", {
  skip: !existsSync(chromium.executablePath()),
}, async () => {
  const bundle = await build({
    entryPoints: ["dist/src/browser.js"],
    bundle: true,
    format: "iife",
    globalName: "ebb",
    write: false,
  });
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    await page.addScriptTag({ content: bundle.outputFiles[0]!.text });
    await page.addScriptTag({ content: `globalThis.replay = ${replay.toString()};` });
    const results = await page.evaluate((fixtures) => {
      const scope = globalThis as unknown as {
        replay: typeof replay;
        ebb: { openDependencyGraph: typeof openDependencyGraph };
      };
      return scope.replay(scope.ebb.openDependencyGraph, fixtures);
    }, vectors);
    checkResults(results);
  } finally {
    await browser.close();
  }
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
  for (const { purl, line, answer } of vectors.queries)
    assert.deepEqual((await graph.lookup(purl, line)) ?? null, answer);
  assert.deepEqual(await graph.lookup(records[0].record.name, "1"), undefined);
  assert.deepEqual(await graph.lookup("pkg:npm/%40demo/a", "1"), { version: "1.1.0", requirements: {} });
  assert.equal(await graph.lookup("pkg:npm/%40demo/a", "2"), undefined);
});
