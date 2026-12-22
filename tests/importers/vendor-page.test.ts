import assert from "node:assert/strict";
import { test } from "node:test";
import { vendorPageDrafts, vendorPages, vendorTables } from "../../tools/importers/vendor-page.js";
import { vendorFeedClaim } from "../../tools/rule-checks/machine/vendor-feed.js";
import { runImporter } from "../../tools/importers/run.js";
import { vendorPageImporters } from "../../tools/importers/vendor-page.js";

const day = "2026-12-09";
const table = (headers: string[], rows: string[][]) =>
  `<table><tr>${headers.map((value) => `<th>${value}</th>`).join("")}</tr>${rows
    .map((row) => `<tr>${row.map((value) => `<td>${value}</td>`).join("")}</tr>`)
    .join("")}</table>`;

test("the generic table reader keeps cell text, sortable values and headings in document order", () => {
  const html =
    "<h1>Product tables</h1><h2>RHEL 9 Release Life Cycle</h2><table><tr><th>Application Stream</th><th>Retirement Date</th></tr>" +
    '<tr><td>PHP 8.1 &amp; friends &amp;lt;b&amp;gt;</td><td data-order="2025-05">May 2025</td></tr></table>' +
    "<table><tr><td>Empty header table</td></tr></table>";
  assert.deepEqual(vendorTables(html), [
    {
      headings: ["Product tables", "RHEL 9 Release Life Cycle"],
      rows: [
        [{ text: "Application Stream" }, { text: "Retirement Date" }],
        [{ text: "PHP 8.1 & friends &lt;b&gt;" }, { text: "May 2025", dataOrder: "2025-05" }],
      ],
    },
    {
      headings: ["Product tables", "RHEL 9 Release Life Cycle"],
      rows: [[{ text: "Empty header table" }]],
    },
  ]);
});

test("RHEL reads uniquely dated retired minor lines under the documented policy", () => {
  const page = vendorPages.find(({ id }) => id === "vendor-rhel")!;
  const body =
    "<p>Non-Update Services for SAP Solutions minor releases</p><pre>8.3 (retired May 31, 2021) 9.3 (retired Apr 30, 2024)</pre>";
  assert.deepEqual(
    vendorPageDrafts(page, body, day).rules.map(({ vers, event, deadline }) => [vers, event, deadline]),
    [
      ["vers:semver/>=8.3.0|<8.4.0", "end-of-support", "2021-05-31"],
      ["vers:semver/>=9.3.0|<9.4.0", "end-of-support", "2024-04-30"],
    ],
  );
  assert.equal(vendorPageDrafts(page, body + "<pre>8.3 (retired June 1, 2021)</pre>", day).rules.length, 1);
});

test("SLES reads service pack and release tables, including a newly published release", () => {
  const page = vendorPages.find(({ id }) => id === "vendor-sles")!;
  const body =
    table(
      ["Service Pack Release", "FCS Date", "General Ends"],
      [["SUSE Linux Enterprise Server 15 SP7", "17 June 2025", "31 Jul 2031"]],
    ) +
    table(
      ["Releases", "FCS Date", "General Ends"],
      [
        ["SUSE Linux Enterprise Server 16.1", "10 Nov 2026", "30 Nov 2028"],
        ["SUSE Linux Enterprise Server 16.2", "Nov 2027", "30 Nov 2029"],
        ["SUSE Linux Enterprise Server 16.3", "Nov 2028", "November 2030"],
        ["SUSE Linux Enterprise Server for NVIDIA 16.4", "Nov 2029", "30 Nov 2031"],
      ],
    );
  const result = vendorPageDrafts(page, body, day);
  assert.deepEqual(
    result.rules.map(({ id, event, deadline }) => [id, event, deadline]),
    [
      ["container.host-sles.eol-15.7", "scheduled-end-of-life", "2031-07-31"],
      ["container.host-sles.eol-16.1", "scheduled-end-of-life", "2028-11-30"],
      ["container.host-sles.eol-16.2", "scheduled-end-of-life", "2029-11-30"],
    ],
  );
  assert.match(result.notes.join("\n"), /16\.3/);
});

test("the RDS PostgreSQL importer and claim gate read the same standard-support column", async () => {
  const importer = vendorPageImporters.find(({ id }) => id === "vendor-rds-postgres")!;
  const url = importer.sources[0]!.url;
  const body = table(
    ["PostgreSQL major version", "Community end of life date", "RDS end of standard support date"],
    [["PostgreSQL 15", "November 2027", "28 February 2028"]],
  );
  const { rules } = await runImporter(importer, { now: new Date(day), fetchText: async () => body });
  const [rule] = rules;
  assert.ok(rule);
  assert.equal(rule.purl, "pkg:generic/aws-rds/postgres");
  assert.equal(rule.deadline, "2028-02-28");
  const captures = new Map([[url, { url, body, sha256: "", at: day }]]);
  assert.equal(vendorFeedClaim(rule, captures)?.date, true);
  assert.equal(vendorFeedClaim({ ...rule, deadline: "2027-11-01" }, captures), undefined);
});
