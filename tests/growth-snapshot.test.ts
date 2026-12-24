import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFile } from "node:fs/promises";
import { test } from "node:test";

import { consumerCount, growthSnapshot } from "../tools/release/growth-snapshot.js";

const now = new Date("2026-11-28T04:50:00Z");
const releases = {
  "api.github.com": { stargazers_count: 0, forks_count: 2 },
  "registry.npmjs.org": { "dist-tags": { latest: "0.2.0" } },
  "api.npmjs.org": { start: "2026-11-20", end: "2026-11-26", downloads: 187 },
};
const graph = `<strong>@velella/ebb</strong><a class="btn-link selected"
  href="/velella-sh/ebb/network/dependents?dependent_type=REPOSITORY">
  <svg aria-hidden="true"><path d="M5.97"/></svg>
  3 Repositories
</a>`;

test("records source counts and the download window from public responses", async () => {
  const { sources, ...snapshot } = await growthSnapshot(now, 7, async (url) => {
    const host = new URL(url).hostname;
    return host === "github.com" ? new Response(graph) : Response.json(releases[host as keyof typeof releases]);
  });
  assert.match(sources.githubDependents, /network\/dependents$/u);
  assert.deepEqual(snapshot, {
    date: "2026-11-28",
    recordedAt: "2026-11-28T04:50:00.000Z",
    stars: 0,
    forks: 2,
    npmLatest: "0.2.0",
    npmWeeklyDownloads: 187,
    npmWeeklyDownloadWindow: { start: "2026-11-20", end: "2026-11-26" },
    githubDependentRepositories: 3,
    npmDependentPackages: null,
    documentedIntegrations: 7,
  });
});

test("records unavailable counts as null and preserves an observed zero", async () => {
  const result = await growthSnapshot(now, 0, async (url) => {
    const host = new URL(url).hostname;
    if (host === "registry.npmjs.org") return Response.json({ dependents: 0 });
    if (host === "github.com") return new Response(graph.replace("@velella/ebb", "@velella/other"));
    if (host === "api.github.com") return new Response("rate-limited", { status: 429 });
    throw new Error("unavailable");
  });
  assert.deepEqual(
    [result.stars, result.forks, result.npmLatest, result.npmWeeklyDownloads, result.githubDependentRepositories],
    [null, null, null, null, null],
  );
  assert.equal(result.npmDependentPackages, 0);
  assert.equal(result.documentedIntegrations, 0);
});

test("the snapshot CLI counts documented integrations and emits the public observations", async () => {
  const preload = `
const fixtures = ${JSON.stringify(releases)};
globalThis.fetch = async (url, options) => {
  const host = new URL(url).hostname;
  const html = host === "github.com";
  if ((!html && !(host in fixtures)) ||
      options.headers.accept !== (html ? "text/html" : "application/json") ||
      options.headers["user-agent"] !== "ebb-growth-snapshot") {
    throw new Error("Unexpected growth observation request");
  }
  return html ? new Response(${JSON.stringify(graph)}) : Response.json(fixtures[host]);
};`;
  const output = execFileSync(
    process.execPath,
    [
      "--import",
      `data:text/javascript,${encodeURIComponent(preload)}`,
      "dist/tools/release/growth-snapshot.js",
      "--stdout",
    ],
    { encoding: "utf8" },
  );
  const snapshot = JSON.parse(output);
  const integrations = JSON.parse(await readFile("metrics/growth/integrations.json", "utf8")).items as {
    status: string;
  }[];
  assert.equal(snapshot.documentedIntegrations, integrations.filter(({ status }) => status === "documented").length);
  assert.equal(snapshot.githubDependentRepositories, 3);
  assert.equal(snapshot.npmWeeklyDownloads, 187);
  assert.equal(snapshot.date, snapshot.recordedAt.slice(0, 10));
});

test("counts each outside repository once and drops own and loose matches", async () => {
  const hit = (name: string, fragment: string) => ({
    html_url: "https://github.com/" + name + "/blob/main/file",
    repository: { full_name: name, owner: { login: name.split("/")[0] } },
    text_matches: [{ fragment }],
  });
  const items = [
    hit("acme/app", '"@velella/ebb": "^0.3.0"'),
    hit("acme/app", "- uses: velella-sh/ebb@v0"),
    hit("acme/docs", "see velella ebb"),
    hit("velella-sh/ebb", "https://velella.sh/ebb/api/v1"),
  ];
  const result = await consumerCount(now, "a".repeat(40), async () =>
    Response.json({ total_count: items.length, incomplete_results: false, items }),
  );
  assert.deepEqual([result.count, result.consumers], [1, ["acme/app"]]);
});

test("a failed code search is an error, not a zero count", async () => {
  await assert.rejects(
    consumerCount(now, "a".repeat(40), async () => new Response("limit", { status: 403 })),
    /HTTP 403/u,
  );
});
