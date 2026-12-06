import assert from "node:assert/strict";
import test from "node:test";
import { checkBudget, recordingSvg, render, summarize } from "../../tools/quickstart-time.js";

const timing = [1000, 900, 1100, 1200, 800];
const report = {
  date: "2026-12-05",
  packageVersion: "0.2.1",
  runUrl: "https://github.com/velella-sh/ebb/actions/runs/1",
  recording: "/ebb/demo/terminal.svg",
  runners: [
    {
      os: "linux" as const,
      architecture: "x64",
      nodeVersion: "v22.23.5",
      packageVersion: "0.2.1",
      samples: { fetchAndExtract: timing, startup: timing, coldCheck: timing },
    },
  ],
};

test("the generated docs show median, range, date, exact npm version, and evidence", () => {
  assert.deepEqual(summarize(timing), { medianMs: 1000, minMs: 800, maxMs: 1200 });
  assert.equal(
    render(report),
    [
      "Cold-start measurements for Ebb `0.2.1` on 2026-12-05. Each runner used five fresh npm caches. [CI run](https://github.com/velella-sh/ebb/actions/runs/1)",
      "",
      "| Runner | Node | Median (ms) | Range (ms) |",
      "| --- | --- | ---: | ---: |",
      "| linux x64 | v22.23.5 | 1000 | 800–1200 |",
      "",
      "![Recorded Ebb quickstart](/ebb/demo/terminal.svg)",
    ].join("\n"),
  );
  assert.match(render({ ...report, candidate: true }), /Ebb `0\.2\.1` candidate on 2026-12-05/u);
  checkBudget(report, { linux: 1000 });
  assert.throws(() => checkBudget(report, { linux: 999 }), /median 1000 ms exceeds budget 999 ms/u);
});

test("the recording takes the last complete screen and escapes transcript characters", () => {
  const command = "npx -y --package ./ebb-release.tgz ebb check pkg:npm/request@2.88.2";
  const svg = recordingSvg(
    [
      "user@machine /tmp/private",
      `$ ${command}`,
      "─────────────────",
      `$ ${command}`,
      "  Rule: npm.package.request.deprecated <checked>",
      "Data: bundled (0.2.1), 1d old (reviewed 2026-12-04)",
      "$ ",
    ].join("\n"),
  );
  assert.equal(svg.split(command).length, 2);
  assert.match(svg, /&lt;checked&gt;/u);
  assert.match(svg, /\.window-bg/u);
  assert.match(svg, /terminal — ebb demo/u);
  assert.doesNotMatch(svg, /user@machine|\/tmp\/private|──/u);
  assert.throws(() => recordingSvg(`$ ${command}\n`), /did not record the lifecycle verdict/u);
});
