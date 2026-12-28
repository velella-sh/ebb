import { existsSync } from "node:fs";
import test from "node:test";
import { build } from "esbuild";
import { chromium } from "playwright";
import type { openDependencyGraph } from "../../src/browser.js";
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
  } finally {
    await browser.close();
  }
});
