import assert from "node:assert/strict";
import { test } from "node:test";
import { createFetchLoader, createJsonLoader } from "../src/data/loader.js";

test("the HTTP loader tries the legacy path only when the ecosystem endpoint fails", async () => {
  const baseUrl = "https://api.example.test/v1";
  const calls: string[] = [];
  const data = { rules: [] };
  const loader = createFetchLoader({
    baseUrl: baseUrl + "/",
    fetch: async (url) => {
      calls.push(String(url));
      if (url === `${baseUrl}/ecosystems/npm.json` || url === `${baseUrl}/pypi.json`) return Response.json(data);
      return new Response(null, { status: 404 });
    },
  });
  assert.deepEqual(await loader.read("registry/npm.json"), data);
  assert.deepEqual(await loader.read("pypi"), data);
  await assert.rejects(loader.read("go.json"), /Failed to fetch static API ecosystem for go: HTTP 404/u);
  assert.deepEqual(calls, [
    `${baseUrl}/ecosystems/npm.json`,
    `${baseUrl}/ecosystems/pypi.json`,
    `${baseUrl}/pypi.json`,
    `${baseUrl}/ecosystems/go.json`,
    `${baseUrl}/go.json`,
  ]);
});

test("the JSON loader resolves ecosystem names and registry paths in both modes", async () => {
  const npm = { rules: [] };
  const python = { rules: [] };
  const loader = createJsonLoader({ npm, "registry/python.json": python, "go.json": false });
  assert.equal(loader.readSync?.("registry/npm.json"), npm);
  assert.equal(await loader.read("python"), python);
  assert.equal(await loader.read("go.json"), false);
  await assert.rejects(loader.read("missing"), /not registered in JSON loader/u);
});
