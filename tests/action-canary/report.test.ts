import { toolWorkspace } from "../tool-workspace.js";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { dockerBases } from "../../.github/action-canary/docker-bases.js";
import { collectReport, summarize } from "../../.github/action-canary/report.js";

test("the canary names twenty unique licensed repositories at full commits and covers the required ecosystems", () => {
  const repositories = JSON.parse(readFileSync(".github/action-canary/repos.json", "utf8")) as Array<{
    owner: string;
    name: string;
    sha: string;
    license: string;
    ecosystems: string[];
    reason: string;
  }>;
  assert.equal(repositories.length, 20);
  assert.equal(new Set(repositories.map((repo) => `${repo.owner}/${repo.name}`)).size, 20);
  assert.deepEqual([...new Set(repositories.flatMap((repo) => repo.ecosystems))].sort(), [
    "docker",
    "github-actions",
    "go",
    "maven",
    "npm",
    "pypi",
  ]);
  for (const repo of repositories) {
    assert.match(repo.sha, /^[a-f0-9]{40}$/u);
    assert.match(repo.license, /^(Apache-2\.0|BSD-[23]-Clause|MIT)$/u);
    assert.ok(repo.reason);
  }
});

test("canary distinguishes lifecycle findings from execution failures and reports coverage and timing", () => {
  const found = collectReport({
    CANARY_REPOSITORY: "test/findings",
    ACTION_OUTCOME: "failure",
    ACTION_REPORT: JSON.stringify({ exitCode: 1, components: 3, statuses: { "end-of-life": 2, ok: 1 } }),
    ACTION_MS: "50",
  });
  const errored = collectReport({
    CANARY_REPOSITORY: "test/error",
    ACTION_OUTCOME: "failure",
  });
  assert.equal(found.hardFailure, false);
  assert.equal(errored.hardFailure, true);
  const report = summarize(
    ["test/findings", "test/error", "test/missing"],
    new Map([
      [found.repository as string, found],
      [errored.repository as string, errored],
    ]),
  );
  assert.deepEqual(report.failures, ["test/error", "test/missing"]);
  assert.match(report.markdown, /\| test\/findings \| 1 \| 3 \| .*end-of-life: 2/u);
  assert.match(report.markdown, /Median Action time: 50 ms/u);
});

test("canary attaches declared official Docker bases without building or evaluating Dockerfile code", () => {
  assert.deepEqual(
    dockerBases(
      [
        "ARG GO=1.27",
        "ARG ALPINE=3.24",
        "FROM --platform=$BUILDPLATFORM golang:${GO}-alpine${ALPINE} AS build",
        "FROM build AS later",
        "FROM docker.io/library/alpine:$ALPINE",
        "FROM alpine:$ALPINE AS duplicate",
        "FROM unverified.example/python:3.13",
        "FROM scratch",
      ].join("\n"),
    ).map(({ purl }) => purl),
    ["pkg:docker/library/golang@1.27-alpine3.24", "pkg:docker/library/alpine@3.24"],
  );
});

test("the Action retains error verdicts for commit pins and the canary links the unassessed refs", () => {
  const shaOnly = collectReport({
    CANARY_REPOSITORY: "test/pinned",
    ACTION_OUTCOME: "failure",
    ACTION_REPORT: JSON.stringify({
      exitCode: 1,
      components: 2,
      statuses: { ok: 1, error: 1 },
      unresolvedActionRefs: 1,
    }),
  });
  assert.equal(shaOnly.hardFailure, false);
  assert.match(summarize(["test/pinned"], new Map([["test/pinned", shaOnly]])).markdown, /Unassessed.+#1622/u);
});

test("canary CLI counts missing reports separately from lifecycle findings", (t) => {
  const { write, read, env, run } = toolWorkspace(t);
  const tool = "../.github/action-canary/report";
  env.CANARY_REPOSITORY = "org/one";
  env.ACTION_OUTCOME = "failure";
  env.ACTION_REPORT = JSON.stringify({ exitCode: 1, components: 2, statuses: { deprecated: 1 } });
  write("repos.json", JSON.stringify(["one", "two"].map((name) => ({ owner: "org", name }))));
  const report = run(tool, "collect", "org--one.json");
  assert.equal(report.status, 0, report.stderr);
  assert.equal(JSON.parse(read("org--one.json")).hardFailure, false);
  const summary = run(tool, "summary", "repos.json", ".");
  assert.equal(summary.stdout.trim(), "1", summary.stderr);
  assert.match(read("canary-summary.md"), /Execution failures: org\/two/);
});
