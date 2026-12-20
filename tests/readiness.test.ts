import assert from "node:assert/strict";
import test from "node:test";
import { readinessPages } from "../tools/site-data/readiness.js";

test("readiness counts each selected package once and keeps missing ranges in the denominator", () => {
  const line = {
    line: "3.11",
    slug: "python-3-11",
    purl: "pkg:github/python/cpython",
    ruleId: null,
    vers: "vers:pypi/>=3.11|<3.12",
    status: "ending",
  };
  const pages = readinessPages(
    [
      line,
      { ...line, status: "ended", line: "3.10" },
      { ...line, purl: "pkg:docker/library/python" },
      { ...line, line: "3.20", slug: "python-3-20", vers: "vers:pypi/>=3.20|<3.21" },
    ],
    [],
    "2026.12.19",
    "2026-12-20",
  );
  assert.deepEqual(
    pages.map((page) => page.id),
    ["python-3-11", "python-3-20"],
  );
  const [sample, future] = pages;
  assert.ok(sample && future);
  assert.deepEqual([sample.supported, sample.unsupported, sample.unknown, sample.percentage], [3, 3, 10, "18.8%"]);
  assert.equal(future.probe, "3.20");
  assert.match(future.summary, /Python 3\.20/);
  for (const page of pages) {
    assert.equal(new Set(page.rows.map((row) => row.purl)).size, page.total);
    assert.equal(page.supported + page.unsupported + page.unknown, page.total);
    assert.equal(
      page.percentage,
      ((100 * page.rows.filter((row) => row.status === "supported").length) / page.total).toFixed(1) + "%",
    );
    for (const row of page.rows) {
      if (row.status === "unknown") assert.equal(row.url, undefined);
      else {
        assert.ok(row.url && row.url.startsWith("https://"));
        assert.ok(page.table.includes(row.url));
      }
    }
  }
});
