import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { render } from "../../tools/release/depth-review.js";

const read = (file: string) => readFileSync(file, "utf8");
const review = JSON.parse(read("metrics/milestones/0.2.8.json"));

test("depth review reconciles the tagged registries and candidate evidence", () => {
  assert.deepEqual(
    review.releases.map((r: { version: string; rules: number; helm: number; distro: number }) => [
      r.version,
      r.rules,
      r.helm,
      r.distro,
    ]),
    [
      ["v0.2.3", 2944, 40, 0],
      ["v0.2.4", 2944, 40, 0],
      ["v0.2.5", 3064, 40, 119],
      ["v0.2.6", 3064, 40, 119],
      ["v0.2.7", 3064, 40, 119],
      ["v0.2.8 candidate", 3064, 40, 119],
    ],
  );
  assert.deepEqual([review.checks, review.seconds, review.runs, review.reruns], [11, 325, 48, 0]);
  assert.deepEqual(
    review.releases.map((r: { agreed: number; compared: number }) => [r.agreed, r.compared]),
    [
      [76, 87],
      [76, 87],
      [137, 154],
      [137, 154],
      [137, 154],
      [137, 154],
    ],
  );
  assert.equal(review.releases[5].commit, review.commit);
  assert.equal(review.structured + review.sourcedAbsence + review.unresolved, review.releases[5].rules);
  assert.deepEqual([review.previous, review.structured, review.sampled, review.confirmed], [1566, 1579, 1238, 421]);
  assert.deepEqual(
    review.releases.map((r: { downloads: number | null }) => r.downloads),
    [null, 1643, 2223, 2223, null, null],
  );
});

test("release verification links the reproducible public report", () => {
  const page = read("docs/depth-review.md");
  assert.equal(page, render(review));
  assert.ok(page.includes("permalink: /depth-review/"));
  const checklist = read("docs/verify.md");
  assert.ok(checklist.includes("(depth-review.md)"));
  assert.ok(checklist.includes("DECISIONS.md#depth-first-roadmap-review"));
  assert.ok(read("DECISIONS.md").includes("(docs/depth-review.md)"));
  assert.ok(checklist.includes("(https://velella.sh/ebb/depth-review/)"));
});
