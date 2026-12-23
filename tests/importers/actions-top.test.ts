import { metric } from "../../tools/metrics/header.js";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { archivedActionCoverage } from "../../tools/coverage/actions-archived.js";
import { buildActionSelection, hasManifest, inspectActions } from "../../tools/importers/selection/actions-top.js";
import { type ImporterContext, ImporterError } from "../../tools/importers/types.js";

test("deduplicates official topics, inspects root manifests and carries previously reviewed Action repos", async () => {
  const recording = JSON.parse(await readFile("tests/fixtures/archived-actions/selection.json", "utf8")) as {
    observedAt: string;
    queries: Record<string, { scope: string; response: unknown }>;
    repositories: string[];
    contents: unknown;
  };
  const tracked = ["actions-rs/toolchain", "actions/checkout", "actions/runner-images"];
  const snapshot = await buildActionSelection(
    {
      now: new Date(`${recording.observedAt}T00:00:00Z`),
      async fetchText(url, options) {
        if (url.endsWith("/graphql")) {
          const { query } = JSON.parse(options!.body!) as { query: string };
          assert.match(query, /HEAD:action\.yml/);
          assert.match(query, /HEAD:action\.yaml/);
          const requested = [...query.matchAll(/repository\(owner: "([^"]+)", name: "([^"]+)"\)/g)].map(
            ([, owner, repo]) => `${owner}/${repo}`,
          );
          assert.deepEqual(requested, recording.repositories);
          return JSON.stringify(recording.contents);
        }
        const q = new URL(url).searchParams.get("q") ?? "";
        const topic = /^topic:([a-z-]+) stars:>=100$/.exec(q)?.[1];
        const query = topic && recording.queries[topic];
        assert.ok(query);
        // The captured search includes a repo: restriction to keep this replay small.
        return JSON.stringify(query.response);
      },
    },
    tracked,
  );
  assert.deepEqual(snapshot.repositories, recording.repositories);
  assert.deepEqual(snapshot.archived, ["actions-rs/toolchain", "actions/upload-release-asset"]);
  assert.deepEqual(snapshot.missingManifest, ["actions/runner-images"]);
  assert.deepEqual(
    snapshot.topics.map(({ archived }) => archived),
    [1, 0, 1],
  );
});

test("rejects incomplete GitHub searches before replacing a selection", async () => {
  const ctx: ImporterContext = {
    now: new Date(),
    async fetchText() {
      return JSON.stringify({ total_count: 100, incomplete_results: true, items: [] });
    },
  };
  await assert.rejects(buildActionSelection(ctx, []), /incomplete search/);
});

test("counts only confirmed whole-version rules and matching runner dates", async () => {
  const result = archivedActionCoverage(
    {
      selectedAt: "2026-12-05",
      archived: ["actions-rs/toolchain", "actions/upload-release-asset"],
      missingManifest: [],
    },
    [
      { issue: 11101, label: "ubuntu-20.04", deadline: "2025-04-15" },
      { issue: 6002, label: "ubuntu-18.04", reason: "Source dates conflict." },
    ],
    [
      { purl: "pkg:github/actions-rs/toolchain", vers: "vers:semver/<1.0.0", event: "deprecated" },
      {
        purl: "pkg:github/actions/upload-release-asset",
        vers: "vers:semver/*",
        event: "end-of-life",
        replacements: [
          { purl: "pkg:github/softprops/action-gh-release", name: "action-gh-release", kind: "successor" },
        ],
      },
      {
        purl: "pkg:generic/github-runner/ubuntu-20.04",
        vers: "vers:semver/*",
        event: "removed",
        deadline: "2025-04-15",
      },
    ],
  );
  assert.equal(result.actions.archived, 2);
  assert.equal(result.actions.covered, 1);
  assert.equal(result.actions.withSuccessor, 1);
  assert.equal(result.runners.announced, 2);
  assert.equal(result.runners.covered, 1);
  assert.equal(result.runners.entries[1]?.reason, "Source dates conflict.");
  const [baseline, selection, announcements, registry] = await Promise.all(
    [
      "metrics/coverage/actions-archived.json",
      "tools/importers/selection/actions-top.json",
      "tools/importers/selection/runner-announcements.json",
      "registry/github-actions.json",
    ].map(async (path) => JSON.parse(await readFile(path, "utf8"))),
  );
  assert.equal(baseline.actions.archived, 48);
  assert.equal(baseline.runners.announced, 18);
  assert.deepEqual(metric(archivedActionCoverage(selection, announcements.rows, registry.rules)), baseline);
});

type Handler = (url: string, body?: string) => unknown;

function context(handler: Handler): ImporterContext {
  return {
    now: new Date("2026-12-09T10:00:00Z"),
    async fetchText(url, options) {
      const result = handler(url, options?.body);
      if (result instanceof Error) throw result;
      return JSON.stringify(result);
    },
  };
}

const blob = { __typename: "Blob" };
const repo = (over: Record<string, unknown> = {}) => ({
  isArchived: false,
  defaultBranchRef: { name: "main" },
  yml: blob,
  yaml: null,
  ...over,
});

test("hasManifest accepts either manifest name and rejects missing repositories", () => {
  assert.equal(hasManifest(undefined), false);
  assert.equal(hasManifest(repo({ yml: null }) as never), false);
  assert.equal(hasManifest(repo({ yml: null, yaml: blob }) as never), true);
});

test("inspectActions batches GraphQL lookups by 25 and drops repositories without a default branch", async () => {
  const names = Array.from({ length: 26 }, (_, index) => `Owner/Repo${index}`);
  const sizes: number[] = [];
  const found = await inspectActions(
    context((_, body) => {
      const query = (JSON.parse(body!) as { query: string }).query;
      const count = (query.match(/repository\(/g) ?? []).length;
      sizes.push(count);
      const data: Record<string, unknown> = {};
      for (let index = 0; index < count; index++) data[`r${index}`] = index === 0 ? null : repo();
      return { data, errors: [{ type: "NOT_FOUND" }] };
    }),
    names,
  );
  assert.deepEqual(sizes, [25, 1]);
  assert.equal(found.size, 24);
  assert.ok(found.has("Owner/Repo2"));
  assert.ok(!found.has("Owner/Repo0"));
});

test("inspectActions fails on GraphQL errors unless a REST fallback is allowed", async () => {
  const failing = context(() => ({ errors: [{ type: "RATE_LIMITED" }, {}] }));
  await assert.rejects(inspectActions(failing, ["a/b"]), /selection is incomplete \(RATE_LIMITED, unknown\)/);
  await assert.rejects(
    inspectActions(
      context(() => ({})),
      ["a/b"],
    ),
    /no data/,
  );
  await assert.rejects(inspectActions(failing, ["bad name"]), /Invalid Action repository/);
});

test("the REST fallback reads metadata and root manifests", async () => {
  const requests: string[] = [];
  const rest = context((url) => {
    if (url.endsWith("/graphql")) return { errors: [{ type: "FORBIDDEN" }] };
    requests.push(url);
    const path = new URL(url).pathname;
    if (path === "/repos/o/missing") return new ImporterError("GET failed: HTTP 404");
    if (path === "/repos/o/live") return { full_name: "O/Live", archived: false, default_branch: "dev" };
    if (path === "/repos/o/dead") return { full_name: "o/dead", archived: true, default_branch: "main" };
    if (path === "/repos/o/dead/contents/action.yml") return new ImporterError("GET failed: HTTP 404");
    if (path === "/repos/o/dead/contents/action.yaml") return { type: "file" };
    if (path === "/repos/o/live/contents/action.yml") return { type: "dir" };
    if (path === "/repos/o/live/contents/action.yaml") return { type: "dir" };
    throw new Error(`unexpected ${url}`);
  });
  const all = await inspectActions(rest, ["o/missing", "o/live", "o/dead"], "all");
  assert.deepEqual([...all.keys()], ["o/live", "o/dead"]);
  assert.equal(hasManifest(all.get("o/live")), false);
  assert.equal(all.get("o/dead")!.yaml?.__typename, "Blob");
  assert.ok(requests.some((url) => url.includes("ref=dev")));

  requests.length = 0;
  const archived = await inspectActions(rest, ["o/live", "o/dead"], "archived");
  assert.equal(requests.filter((url) => url.includes("/contents/")).length, 2);
  assert.equal(archived.get("o/live")!.isArchived, false);
  assert.equal(archived.get("o/dead")!.isArchived, true);
});

test("the REST fallback rejects inconsistent metadata and surfaces non-404 failures", async () => {
  const graphql = { errors: [{ type: "FORBIDDEN" }] };
  const mismatch = context((url) =>
    url.endsWith("/graphql") ? graphql : { full_name: "x/y", archived: false, default_branch: "m" },
  );
  // A renamed repository is skipped, unless the archived importer would silently lose a rule.
  assert.equal((await inspectActions(mismatch, ["o/p"], "all")).size, 0);
  const moved = context((url) =>
    url.endsWith("/graphql") ? graphql : { full_name: "x/y", archived: true, default_branch: "m" },
  );
  await assert.rejects(inspectActions(moved, ["o/p"], "archived"), /different repository for o\/p/);
  const noBranch = context((url) => (url.endsWith("/graphql") ? graphql : { full_name: "o/p", archived: false }));
  await assert.rejects(inspectActions(noBranch, ["o/p"], "all"), /unexpected repository metadata/);
  const server = context((url) => (url.endsWith("/graphql") ? graphql : new ImporterError("GET failed: HTTP 500")));
  await assert.rejects(inspectActions(server, ["o/p"], "all"), /HTTP 500/);
});

function search(items: Record<string, { name: string; archived: boolean }[]>, total?: (url: URL) => number) {
  return (url: string): unknown => {
    const parsed = new URL(url);
    const topic = /topic:([a-z-]+)/.exec(parsed.searchParams.get("q")!)![1]!;
    const list = items[topic] ?? [];
    return {
      total_count: total ? total(parsed) : list.length,
      incomplete_results: false,
      items: list.map(({ name, archived }) => ({ full_name: name, archived })),
    };
  };
}

test("buildActionSelection records archived repositories and those missing manifests", async () => {
  const found = {
    "github-actions": [
      { name: "a/one", archived: true },
      { name: "a/two", archived: false },
    ],
    actions: [{ name: "a/one", archived: true }],
  };
  const handle = search(found);
  const selection = await buildActionSelection(
    context((url, body) => {
      if (url.endsWith("/graphql")) {
        const names = [...JSON.parse(body!).query.matchAll(/name: "([^"]+)"/g)].map((match) => match[1]);
        return {
          data: Object.fromEntries(
            names.map((name, index) => [
              `r${index}`,
              name === "two" ? repo({ yml: null }) : repo({ isArchived: name === "one" }),
            ]),
          ),
        };
      }
      return handle(url);
    }),
    ["Carried/Tracked"],
  );
  assert.equal(selection.selectedAt, "2026-12-09");
  assert.deepEqual(selection.topics, [
    { topic: "github-actions", repositories: 2, archived: 1 },
    { topic: "github-action", repositories: 0, archived: 0 },
    { topic: "actions", repositories: 1, archived: 1 },
  ]);
  assert.deepEqual(selection.repositories, ["a/one", "carried/tracked"]);
  assert.deepEqual(selection.archived, ["a/one"]);
  assert.deepEqual(selection.missingManifest, ["a/two"]);
});

test("buildActionSelection splits oversized star ranges and pages through results", async () => {
  const ranges: string[] = [];
  const rows = Array.from({ length: 150 }, (_, index) => ({
    name: `o/r${String(index).padStart(3, "0")}`,
    archived: false,
  }));
  const selection = await buildActionSelection(
    context((url) => {
      if (url.endsWith("/graphql")) return { data: {} };
      const parsed = new URL(url);
      const q = parsed.searchParams.get("q")!;
      if (!q.includes("topic:github-actions ")) return { total_count: 0, incomplete_results: false, items: [] };
      const range = /stars:(\S+)/.exec(q)![1]!;
      ranges.push(range);
      if (range === ">=100") return { total_count: 1500, incomplete_results: false, items: [] };
      if (range === "100..200") {
        const page = Number(parsed.searchParams.get("page"));
        return {
          total_count: 150,
          incomplete_results: false,
          items: rows.slice((page - 1) * 100, page * 100).map(({ name }) => ({ full_name: name, archived: false })),
        };
      }
      return { total_count: 0, incomplete_results: false, items: [] };
    }),
    [],
  );
  assert.deepEqual(ranges.slice(0, 3), [">=100", "100..200", "201.."].slice(0, 2).concat(ranges[2]!));
  assert.equal(selection.topics[0]!.repositories, 150);
  assert.equal(selection.missingManifest.length, 150);
});

test("buildActionSelection fails closed on incomplete, shifting or short search results", async () => {
  const incomplete = context(() => ({ total_count: 1, incomplete_results: true, items: [] }));
  await assert.rejects(buildActionSelection(incomplete, []), /incomplete search for github-actions/);

  const short = context((url) =>
    url.includes("/search/")
      ? { total_count: 2, incomplete_results: false, items: [{ full_name: "a/b", archived: false }] }
      : {},
  );
  await assert.rejects(buildActionSelection(short, []), /did not yield every github-actions repository/);

  const shifting = context((url) => {
    const page = Number(new URL(url).searchParams.get("page"));
    return { total_count: page === 1 ? 101 : 102, incomplete_results: false, items: [] };
  });
  await assert.rejects(buildActionSelection(shifting, []), /changed while paging/);

  const stuck = context(() => ({ total_count: 2000, incomplete_results: false, items: [] }));
  await assert.rejects(buildActionSelection(stuck, []), /More than 1,000 github-actions repositories have \d+ stars/);
});
