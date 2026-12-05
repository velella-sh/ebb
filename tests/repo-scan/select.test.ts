import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { selectRepositories, type SelectionSnapshot } from "../../tools/repo-scan/select.js";

const dir = "tools/repo-scan/";
const snapshot = JSON.parse(readFileSync(`${dir}search.json`, "utf8")) as SelectionSnapshot;

test("replays the recorded GitHub response to all 50 exact repository pins", () => {
  const pins = selectRepositories(snapshot);
  assert.equal(pins.length, 50);
  assert.equal(new Set(pins.map((pin) => pin.repository)).size, 50);
  for (const group of ["npm", "pypi", "go", "jvm", "docker"]) {
    assert.equal(pins.filter((pin) => pin.manifestType === group).length, 10);
  }
  assert.equal(`${JSON.stringify(pins, null, 2)}\n`, readFileSync(`${dir}repos.json`, "utf8"));
});

test("rejects ineligible repositories before consulting their pinned tree", () => {
  const [page] = snapshot.pages;
  assert.ok(page);
  const template = page.repositories[0];
  assert.ok(template);
  const excluded = [
    { full_name: "owner/archived", archived: true },
    { full_name: "owner/fork", fork: true },
    { full_name: "owner/private", private: true },
    { full_name: "owner/mirror", mirror_url: "https://example.test/original" },
    { full_name: "owner/alias", description: "Unofficial mirror of a real upstream" },
    { full_name: "owner/awesome-tools" },
    { full_name: "owner/list", topics: ["awesome-list"] },
    { full_name: "velella-sh/ours" },
  ].map((fields) => ({ ...template, ...fields, stargazers_count: 100_000_000 }));
  const withExcluded = {
    ...snapshot,
    pages: [{ ...page, repositories: [...excluded, ...page.repositories] }, ...snapshot.pages.slice(1)],
  };
  assert.deepEqual(selectRepositories(withExcluded), selectRepositories(snapshot));
});
