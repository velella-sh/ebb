import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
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

test("the shortlist CLI ranks packages using registry metadata and pinned repository policies", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "ebb-shortlist-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const npm = join(dir, "npm.json");
  const pypi = join(dir, "pypi.json");
  const output = join(dir, "candidates.json");
  const preload = join(dir, "offline.mjs");
  await Promise.all([
    writeFile(
      npm,
      JSON.stringify({ registry: "npm", sourceUrl: "npm snapshot", packages: [{ name: "@angular/core" }] }),
    ),
    writeFile(pypi, JSON.stringify({ registry: "pypi", sourceUrl: "PyPI snapshot", packages: [{ name: "example" }] })),
    writeFile(
      preload,
      `import childProcess from "node:child_process";
import timers from "node:timers/promises";
import { syncBuiltinESMExports } from "node:module";

const policy = ${JSON.stringify(table)};
childProcess.spawnSync = (command, args) => {
  if (command !== "gh" || args[1] !== "graphql" || !args[3].includes('owner:"angular",name:"angular"')) {
    throw new Error("Unexpected repository lookup");
  }
  const repo = (nameWithOwner, databaseId) => ({
    nameWithOwner, databaseId, defaultBranchRef: { target: { oid: ${JSON.stringify(commit)} } },
  });
  return { stdout: JSON.stringify({ data: {
    r0: { ...repo("angular/angular", 12), f10: { text: "# Contributing" },
      pullRequests: { nodes: [
        { authorAssociation: "OWNER", mergedAt: new Date().toISOString(), url: "https://github.com/angular/angular/pull/1" },
        { authorAssociation: "CONTRIBUTOR", mergedAt: new Date().toISOString(), url: "https://github.com/angular/angular/pull/2" },
      ] },
    },
    r1: { ...repo("Example/Python", 22), f0: { text: policy } },
    r2: null,
  }, errors: [{ type: "NOT_FOUND" }] }) };
};
timers.setTimeout = async () => {};
syncBuiltinESMExports();

globalThis.fetch = async (input) => {
  const { hostname, pathname } = new URL(input);
  if (hostname === "registry.npmjs.org" && pathname === "/@angular%2fcore/latest") {
    return Response.json({ repository: { url: "https://github.com/angular/angular" } });
  }
  if (hostname === "pypi.org" && pathname === "/pypi/example/json") {
    return Response.json({ info: { home_page: "https://github.com/Example/Python" } });
  }
  if (hostname === "raw.githubusercontent.com" && pathname.startsWith("/angular/angular/")) return new Response(policy);
  if (hostname === "api.npmjs.org" && pathname.endsWith("/%40angular%2Fcore")) return Response.json({ downloads: 200 });
  if (hostname === "pypistats.org" && pathname === "/api/packages/example/recent") {
    return Response.json({ data: { last_week: 100 } });
  }
  return new Response(null, { status: 404 });
};
`,
    ),
  ]);
  const period = "2026-11-23:2026-11-29";
  execFileSync(process.execPath, [
    "--import",
    preload,
    "dist/tools/declared/find-candidates.js",
    npm,
    pypi,
    period,
    output,
  ]);
  const result = JSON.parse(await readFile(output, "utf8"));
  assert.equal(result.npmPeriod, period);
  assert.deepEqual(result.rankingSources, ["npm snapshot", "PyPI snapshot"]);
  assert.deepEqual(
    result.candidates.map((entry: ResolvedPackage) => [entry.package, entry.weeklyDownloads]),
    [
      ["@angular/core", 200],
      ["example", 100],
    ],
  );
  assert.match(result.candidates[0].evidence, /^https:\/\/github\.com\/angular\/angular\/blob\/[a-f0-9]{40}\/adev\//u);
  assert.equal(result.candidates[0].outsidePullRequest, "https://github.com/angular/angular/pull/2");
  assert.equal(result.candidates[0].acceptsOutsidePullRequests, true);
  assert.equal(result.candidates[1].evidence, `https://github.com/Example/Python/blob/${commit}/SECURITY.md`);
  assert.equal(result.candidates[1].acceptsOutsidePullRequests, false);

  const tool = "dist/tools/declared/find-candidates.js";
  const invalidWeek = spawnSync(process.execPath, [tool, npm, pypi, "last-week", output], { encoding: "utf8" });
  assert.equal(invalidWeek.status, 1);
  assert.match(invalidWeek.stderr, /Usage: find-candidates/u);
  const swapped = spawnSync(process.execPath, [tool, pypi, npm, period, output], { encoding: "utf8" });
  assert.equal(swapped.status, 1);
  assert.match(swapped.stderr, /Expected npm and PyPI top-package snapshots in that order/u);
});
