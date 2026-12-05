import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import {
  detectSupport,
  findCandidates,
  type RepositoryObservation,
  repositoryFromMetadata,
  type ResolvedPackage,
} from "../../tools/declared/find-candidates.js";

// The version/status syntax was recorded from a project's GitHub security policy.
const table =
  "## Supported Versions\n\n| Version | Supported |\n| ------- | --------- |\n| 2.8.x | :white_check_mark: |";
const commit = "0123456789abcdef0123456789abcdef01234567";

test("identify explicit policy tables and support listings, excluding generic templates", () => {
  assert.equal(detectSupport(table), "table");
  assert.equal(detectSupport("## Version support\n\n- v1.2: no longer supported."), "list");
  assert.equal(detectSupport("Use this section to tell people about which versions\n" + table), undefined);
  assert.equal(detectSupport("| Runtime | Supported |\n| ------- | --------- |\n| 2.8.x | yes |"), undefined);
  assert.equal(detectSupport("## Reporting a Vulnerability\nReport version 2.6.1."), undefined);
});

test("accept project repositories from registry evidence and derive pinned policy URLs", () => {
  assert.equal(
    repositoryFromMetadata("npm", { repository: { url: "git+https://github.com/example/project.git" } }),
    "example/project",
  );
  assert.equal(
    repositoryFromMetadata("pypi", { info: { project_urls: { Source: "https://github.com/example/project" } } }),
    "example/project",
  );
  assert.equal(
    repositoryFromMetadata("pypi", { info: { project_urls: { Issues: "https://github.com/other/project/issues" } } }),
    undefined,
  );
  const pkg: ResolvedPackage = {
    registry: "npm",
    package: "example",
    repository: "example/project",
    registrySource: "https://registry.npmjs.org/example/latest",
    weeklyDownloads: 100,
    downloadsSource: "https://api.npmjs.org/downloads/point/last-week/example",
  };
  const observation: RepositoryObservation = {
    name: "Example/Project",
    id: 21,
    commit,
    archived: false,
    fork: false,
    files: [{ path: ".github/SECURITY.md", markdown: table }],
    contributionGuide: "CONTRIBUTING.md",
    outsidePullRequest: "https://github.com/example/project/pull/42",
  };
  const results = findCandidates([pkg, { ...pkg, weeklyDownloads: 110, package: "better" }], [observation]);
  assert.equal(results.length, 1);
  assert.equal(results[0]?.package, "better");
  assert.equal(results[0]?.evidence, `https://github.com/Example/Project/blob/${commit}/.github/SECURITY.md`);
  assert.equal(results[0]?.acceptsOutsidePullRequests, true);
  assert.deepEqual(findCandidates([pkg], [{ ...observation, archived: true }]), []);
  assert.deepEqual(
    findCandidates([{ ...pkg, repository: "velella-sh/project" }], [{ ...observation, name: "velella-sh/project" }]),
    [],
  );
});

test("the published shortlist has at least 40 distinct ranked projects with immutable evidence", async () => {
  const { candidates } = JSON.parse(await readFile("tools/declared/candidates.json", "utf8")) as {
    candidates: ReturnType<typeof findCandidates>;
  };
  assert.ok(candidates.length >= 40);
  assert.equal(new Set(candidates.map(({ repository }) => repository.toLowerCase())).size, candidates.length);
  for (const [index, candidate] of candidates.entries()) {
    assert.ok(candidate.weeklyDownloads > 0);
    assert.ok(candidate.weeklyDownloads <= (candidates[index - 1]?.weeklyDownloads ?? Number.MAX_SAFE_INTEGER));
    assert.match(candidate.evidence, /^https:\/\/github\.com\/[^/]+\/[^/]+\/blob\/[a-f0-9]{40}\//u);
    assert.equal(
      new URL(candidate.registrySource).hostname,
      candidate.registry === "npm" ? "registry.npmjs.org" : "pypi.org",
    );
    assert.equal(candidate.acceptsOutsidePullRequests, !!candidate.contributionGuide && !!candidate.outsidePullRequest);
    assert.ok(!candidate.repository.toLowerCase().startsWith("velella-sh/"));
  }
});
