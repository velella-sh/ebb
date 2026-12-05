import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";

import { archivedActionCoverage } from "../../tools/coverage/actions-archived.js";
import { buildActionSelection } from "../../tools/importers/selection/actions-top.js";
import type { ImporterContext } from "../../tools/importers/types.js";

test("deduplicates official topics, inspects root manifests and carries previously reviewed Action repos", async () => {
  const snapshot = await buildActionSelection(
    {
      now: new Date("2026-12-05T00:00:00Z"),
      async fetchText(url, options) {
        if (url.endsWith("/graphql")) {
          const { query } = JSON.parse(options!.body!) as { query: string };
          assert.match(query, /HEAD:action\.yml/);
          assert.match(query, /HEAD:action\.yaml/);
          assert.match(query, /tracked-action/);
          return JSON.stringify({
            data: {
              r0: { defaultBranchRef: { name: "master" }, isArchived: true, yml: { __typename: "Blob" }, yaml: null },
              r1: { defaultBranchRef: { name: "main" }, isArchived: false, yml: { __typename: "Blob" }, yaml: null },
              r2: { defaultBranchRef: { name: "main" }, isArchived: false, yml: null, yaml: null },
              r3: { defaultBranchRef: { name: "main" }, isArchived: true, yml: null, yaml: null },
            },
          });
        }
        const q = new URL(url).searchParams.get("q");
        const items =
          q === "topic:github-actions stars:>=100"
            ? [
                { full_name: "actions-rs/toolchain", archived: true },
                { full_name: "actions/runner-images", archived: false },
              ]
            : q === "topic:github-action stars:>=100"
              ? [{ full_name: "actions-rs/toolchain", archived: true }]
              : [{ full_name: "actions/checkout", archived: false }];
        return JSON.stringify({ total_count: items.length, incomplete_results: false, items });
      },
    },
    ["actions/tracked-action"],
  );
  assert.deepEqual(snapshot.repositories, ["actions-rs/toolchain", "actions/checkout", "actions/tracked-action"]);
  assert.deepEqual(snapshot.archived, ["actions-rs/toolchain"]);
  assert.deepEqual(snapshot.missingManifest, ["actions/runner-images", "actions/tracked-action"]);
  assert.deepEqual(
    snapshot.topics.map(({ archived }) => archived),
    [1, 1, 0],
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
  const baseline = JSON.parse(await readFile("metrics/coverage/actions-archived.json", "utf8"));
  assert.equal(baseline.actions.archived, 48);
  assert.equal(baseline.runners.announced, 17);
});
