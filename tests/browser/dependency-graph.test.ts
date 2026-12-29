import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import test from "node:test";
import { build } from "esbuild";
import { chromium } from "playwright";
import type { openDependencyGraph, resolveTreeAtDate } from "../../src/browser.js";
import { buildDependencyGraph } from "../../tools/release/build-dependency-graph.js";
import { checkResults, replay, vectors } from "../conformance/dependency-graph/replay.js";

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
    async function* crawl() {
      yield {
        registry: "npm" as const,
        record: {
          name: "example",
          checked: "2026-12-27",
          versions: [
            ["1.0.0", "2026-12-25"],
            ["1.1.0", "2026-12-27"],
          ] as [string, string][],
          lines: { "1": { version: "1.1.0", dependencies: {} } },
          resolution: { "1.0.0": { requirements: {} }, "1.1.0": { requirements: {} } },
        },
      };
    }
    const { bytes } = await buildDependencyGraph(crawl(), undefined, true);
    const tree = await page.evaluate(
      async (file) => {
        const { ebb } = globalThis as unknown as {
          ebb: { openDependencyGraph: typeof openDependencyGraph; resolveTreeAtDate: typeof resolveTreeAtDate };
        };
        const blob = new Blob([new Uint8Array(file)]);
        const graph = await ebb.openDependencyGraph({
          size: blob.size,
          async read(start, length) {
            return new Uint8Array(await blob.slice(start, start + length).arrayBuffer());
          },
        });
        return ebb.resolveTreeAtDate(graph, "pkg:npm/example", { asOf: "2026-12-26" });
      },
      [...bytes],
    );
    assert.deepEqual(tree, {
      root: { purl: "pkg:npm/example", version: "1.0.0", published: "2026-12-25", dependencies: [] },
      issues: [],
    });
  } finally {
    await browser.close();
  }
});
