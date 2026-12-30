// The gate of the WebAssembly build: it answers as the TypeScript browser entry does, and the Workers examples and a
// browser run on it. Run `sh crates/ebb-wasm/build.sh` first, then `node --test crates/ebb-wasm/test/wasm.test.mjs`.
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { createServer } from "node:http";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";
import esbuild from "esbuild";
import { convertV4MiniflareOptions, Miniflare } from "miniflare";
import { chromium } from "playwright";
import { check, checkAll, initSync, rulesFor } from "../js/ebb.js";

const root = fileURLToPath(new URL("../../../", import.meta.url));
const glue = `${root}crates/ebb-wasm/js/`;
const wasm = readFileSync(`${glue}ebb.wasm`);
initSync(wasm);

const bundle = async (options) => {
  const built = await esbuild.build({ bundle: true, format: "esm", write: false, absWorkingDir: root, ...options });
  return built.outputFiles[0].text;
};

const outcome = (run) => {
  try {
    return { ok: JSON.parse(JSON.stringify(run())) };
  } catch (error) {
    return { error: error.message };
  }
};

test("every case gets the answer of the TypeScript browser entry", async () => {
  const text = await bundle({ entryPoints: ["src/browser.ts"], platform: "browser", minify: true });
  console.log(`TypeScript browser bundle: ${text.length} bytes, ${gzipSync(text, { level: 9 }).length} gzipped`);
  console.log(`ebb.wasm: ${wasm.length} bytes, ${gzipSync(wasm, { level: 9 }).length} gzipped`);
  const ts = await import(`data:text/javascript;base64,${Buffer.from(text).toString("base64")}`);
  const items = readdirSync(`${root}cases`).flatMap(
    (file) => JSON.parse(readFileSync(`${root}cases/${file}`, "utf8")).cases,
  );
  const options = { asOf: "2026-12-31" };
  for (const { purl, version } of items) {
    for (const [name, mine, theirs] of [
      ["check", () => check(purl, version, options), () => ts.check(purl, version, options)],
      ["rulesFor", () => rulesFor(purl), () => ts.rulesFor(purl)],
    ]) {
      assert.deepEqual(outcome(mine), outcome(theirs), `${name} ${purl} ${version}`);
    }
  }
  const batch = [...items.slice(0, 50), { purl: "not a purl", version: "1" }];
  assert.deepEqual(outcome(() => checkAll(batch)), outcome(() => ts.checkAll(batch)));
  assert.ok(items.length > 100, "the cases were read");
});

for (const [name, entry] of [
  ["cloudflare", 'export { default } from "./examples/workers/cloudflare/src/index.ts";'],
  ["vercel", 'import fetch from "./examples/workers/vercel/api/check.ts"; export default { fetch };'],
]) {
  test(`the ${name} example runs in workerd on the WebAssembly build`, async () => {
    const script = await bundle({
      stdin: { contents: entry, resolveDir: root },
      alias: { "@velella/ebb": "./crates/ebb-wasm/js/worker.js" },
      external: ["*.wasm"],
    });
    const worker = new Miniflare(
      convertV4MiniflareOptions({
        compatibilityDate: "2024-11-12",
        modules: [
          { type: "ESModule", path: "index.mjs", contents: script },
          { type: "CompiledWasm", path: "ebb.wasm", contents: wasm },
        ],
      }),
    );
    try {
      const path = name === "cloudflare" ? "/check" : "/api/check";
      const response = await worker.dispatchFetch(`http://localhost${path}?purl=pkg:npm/request&version=2.88.2`);
      assert.equal(response.status, 200, await response.clone().text());
      assert.equal((await response.json()).status, "deprecated");
    } finally {
      await worker.dispose();
    }
  });
}

test("a page runs on the WebAssembly build", async () => {
  const script = await bundle({ entryPoints: [`${glue}browser.js`], platform: "browser" });
  const server = createServer((request, response) => {
    const [type, body] = {
      "/browser.js": ["text/javascript", script],
      "/ebb.wasm": ["application/wasm", wasm],
    }[request.url] ?? ["text/html", '<script type="module">window.ebb = await import("/browser.js")</script>'];
    response.writeHead(200, { "Content-Type": type }).end(body);
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  // CI has Google Chrome already; a checkout with Playwright's Chromium uses that.
  const browser = await chromium.launch().catch(() => chromium.launch({ channel: "chrome" }));
  try {
    const page = await browser.newPage();
    await page.goto(`http://127.0.0.1:${server.address().port}/`);
    await page.waitForFunction(() => window.ebb);
    const status = await page.evaluate(() => window.ebb.check("node", "18.20.4").status);
    assert.equal(status, "end-of-life");
  } finally {
    await browser.close();
    server.close();
  }
});
