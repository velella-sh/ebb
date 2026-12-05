import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";

import { archivedActionCoverage } from "../../tools/coverage/actions-archived.js";
import { buildActionSelection } from "../../tools/importers/selection/actions-top.js";
import type { ImporterContext } from "../../tools/importers/types.js";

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
  assert.deepEqual(archivedActionCoverage(selection, announcements.rows, registry.rules), baseline);
});
