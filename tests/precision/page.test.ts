import { toolWorkspace } from "../tool-workspace.js";
import { test } from "node:test";
import assert from "node:assert/strict";
import { check, render, summary } from "../../tools/precision/page.js";
import { checkCounts, summarize } from "../../tools/precision/report.js";

test("published cells include unreachable rules and detect stale values", (t) => {
  const group = summarize(
    "demo",
    2,
    new Map([
      ["a", "agree"],
      ["b", "unverified"],
    ]),
  );
  assert.equal(group.precision, 0.5);
  assert.deepEqual([group.checked, group.coverage, group.correctness], [1, 0.5, 1]);
  const none = summarize("none", 1, new Map([["c", "unverified"]]));
  assert.deepEqual([none.checked, none.coverage, none.correctness], [0, 0, null]);
  assert.deepEqual([checkCounts([]).coverage, checkCounts([]).correctness], [null, null]);
  assert.match(summary({ groups: [none], date: "2026-12-19", seed: "test" }), /correctness\]\(#correctness\) —/);
  const report = { groups: [group], date: "2026-12-19", seed: "test" };
  const html =
    "Audit date " +
    report.date +
    "<table>" +
    render(report)
      .split("\n")
      .filter((s) => s.startsWith("| ") && !s.startsWith("| ---"))
      .map(
        (row) =>
          "<tr>" +
          row
            .split("|")
            .slice(1, -1)
            .map((cell) => "<td>" + cell + "</td>")
            .join("") +
          "</tr>",
      )
      .join("") +
    "</table>";
  const { write, read, run } = toolWorkspace(t);
  write("metrics/precision/" + report.date + ".json", JSON.stringify(report));
  write("docs/accuracy.md", "Intro\n<!-- precision:start --><!-- precision:end -->");
  write("README.md", "<!-- precision:start --><!-- precision:end -->");
  const update = run("precision/page");
  assert.equal(update.status, 0, update.stderr);
  assert.equal(read("docs/accuracy.md"), "Intro\n" + render(report));
  write("offline.mjs", "globalThis.fetch=async()=>new Response(" + JSON.stringify(html) + ");");
  const published = run("precision/page", "public");
  assert.equal(published.status, 0, published.stderr);
  check(html, report);
  assert.throws(() => check(html.replace("50.0%", "51.0%"), report));
});

test("the release comparison and candidate page use the same matched cohorts and safety decisions", async () => {
  const { history } = await import("../../tools/precision/report.js");
  const { comparison } = await import("../../tools/precision/page.js");
  const { readFile } = await import("node:fs/promises");
  const reports = await history();
  const latest = reports.at(-1)!;
  const first = reports[0]!;
  for (const group of first.baseline!.groups) {
    assert.deepEqual(first.groups.find((g) => g.importer === group.importer)?.ids, group.ids);
  }
  const rows = comparison(reports);
  assert.equal(rows.length, latest.groups.length);
  for (const row of rows) {
    if (row.threshold === undefined) continue;
    assert.ok(row.threshold >= 0.9);
    assert.equal(row.gate, row.precision < row.threshold ? "Hold" : "Pass");
    if (row.gate === "Hold") assert.equal(row.pause, "below precision floor");
  }
  assert.ok((await readFile("docs/accuracy.md", "utf8")).includes(render(latest, reports)));
  assert.ok((await readFile("README.md", "utf8")).includes(summary(latest, "docs/accuracy.md")));
});
