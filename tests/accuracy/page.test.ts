import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { renderPage } from "../../tools/accuracy/page.js";
import type { Report } from "../../tools/accuracy/compare.js";
import type { Judgment } from "../../tools/accuracy/page.js";

test("regenerates the recorded public page and accounts for every initial disagreement", () => {
  const home = "metrics/accuracy/";
  const page = readFileSync("docs/accuracy.md", "utf8");
  const raw =
    /raw\.githubusercontent\.com\/velella-sh\/ebb\/main\/metrics\/accuracy\/(20\d\d-\d\d(?:-\d\d)?\.json)/u.exec(
      page,
    )?.[1];
  assert.ok(raw);
  const report = JSON.parse(readFileSync(`${home}${raw}`, "utf8")) as Report;
  const triage = JSON.parse(readFileSync(`${home}triage.json`, "utf8")).items as Judgment[];
  assert.equal(renderPage(page, report, raw, triage), page);
  const baseline = JSON.parse(readFileSync(`${home}2026-12.json`, "utf8")) as Report;
  for (const row of baseline.rows.filter(({ outcome }) => outcome === "differ")) {
    assert.ok(
      triage.some(
        ({ product, cycle, field, ebb, upstream }) =>
          product === row.product &&
          cycle === row.cycle &&
          field === row.field &&
          ebb === row.ebb[0]?.date &&
          upstream === row.upstream,
      ),
      `untriaged baseline: ${row.product} ${row.cycle} ${row.field}`,
    );
  }
});
