import assert from "node:assert/strict";
import { test } from "node:test";
import { distroDrafts } from "../../tools/importers/distros.js";

const day = "2026-12-09";

test("Ubuntu uses precise server dates and keeps Ubuntu's existing PURL and VERS spelling", () => {
  const csv = ["version,eol,eol-server", "24.04 LTS,2029-05-30,2029-05-31", "27.04,2028-01-20", "28.04 LTS,,"].join(
    "\n",
  );
  const rules = distroDrafts("ubuntu", csv, day);
  assert.deepEqual(
    rules.map(({ id, purl, vers, event, deadline }) => [id, purl, vers, event, deadline]),
    [
      [
        "container.host-ubuntu.eol-24.04",
        "pkg:generic/ubuntu",
        "vers:semver/>=24.4.0|<24.5.0",
        "scheduled-end-of-life",
        "2029-05-31",
      ],
      [
        "container.host-ubuntu.eol-27.04",
        "pkg:generic/ubuntu",
        "vers:semver/>=27.4.0|<27.5.0",
        "scheduled-end-of-life",
        "2028-01-20",
      ],
    ],
  );
});

test("Debian distinguishes standard support from the LTS deadline", () => {
  const rules = distroDrafts("debian", "version,eol,eol-lts\n12,2026-07-11,2028-06-30\n14,,", day);
  assert.deepEqual(
    rules.map(({ purl, event, deadline }) => [purl, event, deadline]),
    [
      ["pkg:generic/debian", "end-of-active-support", "2026-07-11"],
      ["pkg:generic/debian", "scheduled-end-of-life", "2028-06-30"],
    ],
  );
});

test("Alpine adopts its branch deadline and drafts future branches, including dates outside one year", () => {
  const body = JSON.stringify({
    release_branches: [
      { rel_branch: "edge" },
      { rel_branch: "v3.24", eol_date: "2028-06-01" },
      { rel_branch: "v3.25", eol_date: "2028-11-01" },
      { rel_branch: "v3.26", eol_date: "2028-11-31" },
    ],
  });
  const rules = distroDrafts("alpine", body, day);
  assert.deepEqual(
    rules.map(({ id, purl, event, deadline }) => [id, purl, event, deadline]),
    [
      ["container.host-alpine.eol-3.24", "pkg:generic/alpine", "scheduled-end-of-life", "2028-06-01"],
      ["container.host-alpine.eol-3.25", "pkg:generic/alpine", "scheduled-end-of-life", "2028-11-01"],
    ],
  );
  assert.equal(distroDrafts("alpine", body, "2028-06-02")[0]?.event, "end-of-life");
});
