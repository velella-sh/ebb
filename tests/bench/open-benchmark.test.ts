import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import {
  components,
  disagreements,
  endOfLifeAnswer,
  endOfLifeCycles,
  nothing,
  TOOLS,
  tally,
} from "../../bench/open-benchmark/compare.js";

test("components are unique, versioned and read at any depth", () => {
  const entry = { purl: "pkg:npm/a@1.0.0" };
  const found = components({
    specVersion: "1.2",
    components: [entry, { purl: "pkg:maven/g/b", version: "2", components: [entry] }, { name: "no-purl" }],
  });
  assert.deepEqual(found, {
    components: [
      { purl: "pkg:maven/g/b", version: "2" },
      { purl: "pkg:npm/a", version: "1.0.0" },
    ],
    unidentified: 1,
  });
});

test("endoflife.date answers come from the longest matching cycle", () => {
  const index = endOfLifeCycles([
    `---
identifiers:
  - purl: pkg:pypi/Django
  - cpe: cpe:/a:djangoproject:django
releases:
  - releaseCycle: "4"
    eol: false
  - releaseCycle: "4.2"
    eol: 2026-04-30
  - releaseCycle: "3"
    eol: true
---
`,
  ]);
  const answer = (version: string) => endOfLifeAnswer(index, { purl: "pkg:pypi/django", version }, "2026-12-27");
  assert.equal(answer("4.2.1").ended, true);
  assert.deepEqual(answer("4.1"), { hasData: true, ended: false, deprecated: false });
  assert.equal(answer("v3.0").ended, true);
  assert.equal(answer("40.0"), nothing);
  assert.equal(endOfLifeAnswer(index, { purl: "pkg:npm/django", version: "4.2" }, "2026-12-27"), nothing);
});

test("disagreements list where Ebb is weaker", () => {
  const ended = { hasData: true, ended: true, deprecated: false };
  const row = (purl: string, ebb = nothing, other = nothing) => ({
    component: { purl, version: "1" },
    answers: { ebb, "endoflife.date": other, trivy: nothing, grype: nothing },
  });
  const rows = [row("pkg:maven/g/a", nothing, ended), row("pkg:npm/b", ended)];
  assert.deepEqual(disagreements(rows), {
    endedElsewhereNotEbb: ["pkg:maven/g/a@1"],
    dataElsewhereNotEbb: ["pkg:maven/g/a@1"],
    endedOnlyEbb: ["pkg:npm/b@1"],
    withoutLineState: { maven: 1, npm: 1 },
  });
});

test("the published numbers are the recorded ones", () => {
  const results = JSON.parse(readFileSync("metrics/benchmark/open-benchmark.json", "utf8"));
  const page = readFileSync("docs/open-benchmark.md", "utf8");
  const number = (value: number) => value.toLocaleString("en-US");
  for (const tool of TOOLS) {
    const cells = Object.values(results.totals[tool] as ReturnType<typeof tally>).map(number);
    assert.match(page, new RegExp(`\\| ${tool.replace(".", "\\.")}[^|]* \\| ${cells.join(" \\| ")} \\|`), tool);
  }
  assert.ok(page.includes(`${number(results.components)} components`));
});
