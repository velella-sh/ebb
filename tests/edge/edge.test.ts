import assert from "node:assert/strict";
import { test } from "node:test";
import esbuild from "esbuild";
import { convertV4MiniflareOptions, Miniflare } from "miniflare";

import { workerBundleSize, workerGzipBudget, workerRawLimit } from "../../tools/bench/bundle-size.js";
const packedProject = process.env.EBB_PACKED_PROJECT;
const edgeEntry = packedProject ? "@velella/ebb" : "./dist/src/browser.js";

test("edge: checks the Cloudflare Worker limit and the project's gzip budget", async () => {
  const { rawBytes, gzipBytes } = await workerBundleSize(edgeEntry, packedProject);
  assert.ok(rawBytes < workerRawLimit, `Worker raw size ${rawBytes} exceeds ${workerRawLimit} bytes`);
  assert.ok(gzipBytes < workerGzipBudget, `Worker gzip size ${gzipBytes} exceeds ${workerGzipBudget} bytes`);
});

test("edge: runs under workerd (Cloudflare Workers runtime)", async () => {
  const workerEntry = `
    import {
      check,
      checkAll,
      createEbb,
      preload,
      replacementFor,
      rulesFor,
      createFetchLoader,
      setDataLoader,
    } from "${edgeEntry}";

    export default {
      async fetch(request) {
        const url = new URL(request.url);
        const action = url.pathname;

        if (action === "/check") {
          const purl = url.searchParams.get("purl") || "";
          const version = url.searchParams.get("version") || "";
          return Response.json(check(purl, version));
        }

        if (action === "/check-all") {
          const body = await request.json();
          return Response.json(checkAll(body));
        }

        if (action === "/replacement") {
          const purl = url.searchParams.get("purl") || "";
          const version = url.searchParams.get("version") || "";
          return Response.json({ replacement: replacementFor(purl, version) });
        }

        if (action === "/rules") {
          const purl = url.searchParams.get("purl") || "";
          return Response.json(rulesFor(purl));
        }

        if (action === "/scoped") {
          const instance = createEbb({ ecosystems: ["npm"] });
          return Response.json(instance.check("pkg:npm/request", "2.88.2"));
        }

        return new Response("Not Found", { status: 404 });
      },
    };
  `;

  const buildResult = await esbuild.build({
    stdin: {
      contents: workerEntry,
      resolveDir: packedProject ?? process.cwd(),
      loader: "ts",
    },
    bundle: true,
    format: "esm",
    platform: "browser",
    target: "es2022",
    write: false,
    conditions: ["workerd", "worker", "edge-light", "browser"],
  });

  const mf = new Miniflare(convertV4MiniflareOptions({ modules: true, script: buildResult.outputFiles[0]!.text }));

  try {
    // 1. check() on deprecated package
    const checkRes = await mf.dispatchFetch("http://localhost/check?purl=pkg:npm/request&version=2.88.2");
    assert.equal(checkRes.status, 200);
    const checkData = (await checkRes.json()) as any;
    assert.equal(checkData.status, "deprecated");
    assert.equal(checkData.matches[0].event, "deprecated");

    // 2. check() on bare name
    const bareRes = await mf.dispatchFetch("http://localhost/check?purl=node&version=18.20.4");
    assert.equal(bareRes.status, 200);
    const bareData = (await bareRes.json()) as any;
    assert.equal(bareData.status, "end-of-life");

    // 3. checkAll() batch
    const batchRes = await mf.dispatchFetch("http://localhost/check-all", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify([
        { purl: "pkg:npm/request", version: "2.88.2" },
        { purl: "pkg:npm/left-pad", version: "1.3.0" },
      ]),
    });
    assert.equal(batchRes.status, 200);
    const batchData = (await batchRes.json()) as any;
    assert.equal(batchData.summary.total, 2);
    assert.equal(batchData.summary.byStatus.deprecated, 2);

    // 4. replacementFor()
    const replRes = await mf.dispatchFetch("http://localhost/replacement?purl=pkg:npm/node-sass&version=9.0.0");
    assert.equal(replRes.status, 200);
    const replData = (await replRes.json()) as any;
    assert.equal(replData.replacement, "pkg:npm/sass");

    // 5. rulesFor()
    const rulesRes = await mf.dispatchFetch("http://localhost/rules?purl=pkg:npm/request");
    assert.equal(rulesRes.status, 200);
    const rulesData = (await rulesRes.json()) as any;
    assert.ok(Array.isArray(rulesData));
    assert.ok(rulesData.length > 0);

    // 6. Scoped createEbb instance
    const scopedRes = await mf.dispatchFetch("http://localhost/scoped");
    assert.equal(scopedRes.status, 200);
    const scopedData = (await scopedRes.json()) as any;
    assert.equal(scopedData.status, "deprecated");
  } finally {
    await mf.dispose();
  }
});
