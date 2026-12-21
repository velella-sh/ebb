import assert from "node:assert/strict";
import test from "node:test";
import { checkPublicPages, compareHash, runKeys, sitemapPages, type Runner } from "../../tools/release/accept.js";

const report = {
  epics: [
    { epic: 1, key: "a", status: "usable" as const, reason: "" },
    { epic: 2, key: "b", status: "usable" as const, reason: "" },
    { epic: 3, key: "c", status: "deferred" as const, reason: "" },
  ],
};
const defs = [
  { key: "a", epic: 1, run: ["pass"] },
  { key: "b", epic: 2, run: ["fail"] },
  { key: "c", epic: 3, run: ["never"] },
];

test("a failing fixture key stops the release and later keys do not run", () => {
  const ran: string[] = [];
  const runner: Runner = (argv, env) => {
    ran.push(`${argv[0]}:${env["EBB_TEST_TARBALL"]}`);
    return { status: argv[0] === "fail" ? 1 : 0, output: "boom" };
  };
  const results = runKeys(report, defs, { EBB_TEST_TARBALL: "t.tgz" }, runner);
  assert.deepEqual(
    results.map((r) => [r.key, r.ok]),
    [
      ["a", true],
      ["b", false],
    ],
  );
  assert.deepEqual(ran, ["pass:t.tgz", "fail:t.tgz"]);
});

test("a usable key without a command fails instead of being skipped", () => {
  const results = runKeys(report, [{ key: "a", epic: 1 }], {}, () => ({ status: 0, output: "" }));
  assert.equal(results[0]?.ok, false);
});

test("tarball hashes must match", () => {
  assert.equal(compareHash("aa", "aa").ok, true);
  assert.equal(compareHash("aa", "bb").ok, false);
});

const sitemap = [
  "https://velella.sh/ebb/ai-models/",
  "https://velella.sh/ebb/ai-models/gpt-4/",
  "https://velella.sh/ebb/readiness/node/",
  "https://velella.sh/ebb/readiness/python/",
  "https://velella.sh/ebb/images/python-3.13/",
  "https://velella.sh/ebb/versions/node/",
  "https://velella.sh/ebb/rules/x/",
]
  .map((u) => `<url><loc>${u}</loc></url>`)
  .join("");

test("the sitemap groups the four static page types and skips their index pages", () => {
  const pages = sitemapPages(sitemap);
  assert.deepEqual(
    Object.entries(pages).map(([type, urls]) => [type, urls.length]),
    [
      ["ai-models", 1],
      ["readiness", 2],
      ["images", 1],
      ["versions", 1],
    ],
  );
});

test("each public page type needs a sitemap entry, a reachable page and a share image", () => {
  const serve = (withImage: boolean) => (argv: string[]) => {
    const url = argv.at(-1)!;
    if (url.endsWith("sitemap.xml")) return { status: 0, output: sitemap };
    if (url.includes("/images/")) return { status: 22, output: "" };
    return { status: 0, output: withImage ? '<meta property="og:image" content="x">' : "<html></html>" };
  };
  const good = checkPublicPages(serve(true));
  assert.deepEqual(
    good.map((r) => [r.key, r.ok]),
    [
      ["pages/ai-models", true],
      ["pages/readiness", true],
      ["pages/images", false],
      ["pages/versions", true],
    ],
  );
  assert.equal(JSON.parse(good[1]!.detail).count, 2);
  assert.ok(checkPublicPages(serve(false)).every((r) => !r.ok));
  assert.ok(checkPublicPages(() => ({ status: 22, output: "" })).every((r) => !r.ok));
});
