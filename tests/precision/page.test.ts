import { test } from "node:test";
import assert from "node:assert/strict";
import { check, render } from "../../tools/precision/page.js";
import { summarize } from "../../tools/precision/report.js";

test("published cells include unreachable rules and detect stale values", () => {
  const group = summarize(
    "demo",
    2,
    new Map([
      ["a", "agree"],
      ["b", "unverified"],
    ]),
  );
  assert.equal(group.precision, 0.5);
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
  check(html, report);
  assert.throws(() => check(html.replace("50.0%", "51.0%"), report));
});
