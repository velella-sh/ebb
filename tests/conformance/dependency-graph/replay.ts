import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { LineDependencies, openDependencyGraph } from "../../../src/index.js";

export const vectors = JSON.parse(readFileSync("tests/conformance/dependency-graph/vectors.json", "utf8")) as {
  files: { name: string; file: string }[];
  queries: { purl: string; line: string; answer: LineDependencies | null }[];
  reject: { name: string; file: string; purl: string; line: string }[];
};

// This helper runs against the public exports in both Node and Chromium.
export async function replay(open: typeof openDependencyGraph, { files, queries, reject }: typeof vectors) {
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
      const answer = await graph.lookup(purl, line);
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

export function checkResults({ valid, failures }: Awaited<ReturnType<typeof replay>>) {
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
