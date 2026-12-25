import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { test } from "node:test";
import { pathToFileURL } from "node:url";
import { sandbox } from "./sandbox.js";

// 120 packages of 1 MB each cannot all be held in a 96 MB heap, as a catalog bootstrap cannot in the default one.
const network = `
globalThis.fetch = async (input) => {
  const url = String(input);
  const at = "2026-12-09T00:00:00Z";
  if (url.endsWith("/catalog0/index.json"))
    return Response.json({ items: [{ "@id": "https://api.nuget.org/v3/catalog0/page1.json", commitTimeStamp: at }] });
  if (url.endsWith("/page1.json"))
    return Response.json({ items: Array.from({ length: 120 }, (_, n) => ({ "nuget:id": "P" + n, commitTimeStamp: at })) });
  const deprecation = url.includes("/p0/") ? { reasons: ["Legacy"] } : undefined;
  const catalogEntry = { version: "1.0.0", listed: true, deprecation };
  return new Response(JSON.stringify({ items: [{ items: [{ catalogEntry }], padding: url.padEnd(1e6, "x") }] }));
};
`;

test("a catalog bootstrap keeps neither unclaimed packages nor their responses in memory", async () => {
  const directory = await sandbox();
  await writeFile(join(directory, "network.mjs"), network);
  execFileSync(
    process.execPath,
    [
      "--max-old-space-size=96",
      "--import",
      pathToFileURL(join(directory, "network.mjs")).href,
      join(process.cwd(), "dist/tools/importers/run.js"),
      "nuget-version-history",
      "--nuget-version-history-state",
      "state.json",
      "--scan-checkpoint",
      "checkpoint",
      "--evidence-out",
      "evidence.json",
      "--out",
      "drafts.json",
    ],
    { cwd: directory, stdio: "pipe" },
  );
  const evidence = await readFile(join(directory, "evidence.json"), "utf8");
  assert.ok(evidence.startsWith('{"responses":[\n'), "evidence is streamed, not one string");
  assert.match(evidence, /\/p0\/index\.json/u);
  assert.doesNotMatch(evidence, /\/p1\/index\.json/u);
});
