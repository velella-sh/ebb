import assert from "node:assert/strict";
import { test } from "node:test";

import { distroDrafts, distroImporters, distroSources, supportedDistroLines } from "../../tools/importers/distros.js";
import { ImporterError } from "../../tools/importers/types.js";

const today = "2026-12-09";

const ubuntu = [
  "version,codename,series,created,release,eol,eol-server",
  "22.04 LTS,Jammy,jammy,2021-10-14,2022-04-21,2027-06-01,2027-06-01",
  "26.04 LTS,Rr,rr,2025-10-01,2026-04-23,2031-04-23",
  "28.04,Future,future,2027-10-01,2028-04-01,2029-01-01",
  "6.06 LTS,Dapper,dapper,2005-10-01,2006-06-01,2011-06-01",
].join("\n");

test("supportedDistroLines keeps only released and unexpired Ubuntu, Debian and Alpine lines", () => {
  assert.deepEqual(supportedDistroLines("ubuntu", ubuntu, today), ["22.04", "26.04"]);
  const debian = [
    "version,series,created,release,eol,eol-lts",
    "12,bookworm,2021-01-01,2023-06-10,2026-06-10,2028-06-30",
    "13,trixie,2023-01-01,2025-08-09,2028-08-09,2030-06-30",
    "sid,sid,1993-08-16,,,",
  ].join("\n");
  assert.deepEqual(supportedDistroLines("debian", debian, today), ["13"]);
  const alpine = JSON.stringify({
    release_branches: [
      { rel_branch: "v3.22", branch_date: "2025-05-30", eol_date: "2027-05-01" },
      { rel_branch: "v3.10", branch_date: "2019-01-01", eol_date: "2020-01-01" },
      { rel_branch: "edge", branch_date: "2025-01-01", eol_date: "2099-01-01" },
      null,
    ],
  });
  assert.deepEqual(supportedDistroLines("alpine", alpine, today), ["3.22"]);
});

test("distroDrafts builds Debian and Alpine rules and filters old lines", () => {
  const debian = ["version,eol,eol-lts", "11,2024-08-14,2026-08-31", "12,2026-06-10,2028-06-30", "sid,,"].join("\n");
  const rules = distroDrafts("debian", debian, today);
  assert.deepEqual(
    rules.map(({ id }) => id),
    ["container.host-debian.end-of-active-support-12", "container.host-debian.eol-12"],
  );
  const alpine = JSON.stringify({
    release_branches: [
      { rel_branch: "v3.21", eol_date: "2026-11-01" },
      { rel_branch: "v3.20", eol_date: "2026-04-01" },
      { rel_branch: "v2.9", eol_date: "2020-01-01" },
      { rel_branch: "v3.22", eol_date: "soon" },
      { rel_branch: "edge" },
    ],
  });
  assert.deepEqual(
    distroDrafts("alpine", alpine, today).map(({ id, deadline }) => [id, deadline]),
    [["container.host-alpine.eol-3.21", "2026-11-01"]],
  );
});

test("malformed feeds are rejected with ImporterError", () => {
  assert.throws(() => distroDrafts("ubuntu", "version,codename\n1,2", today), ImporterError);
  assert.throws(
    () => distroDrafts("debian", "version,eol,eol-lts\n12,a,b,c", today),
    /Unexpected distro-info-data row/,
  );
  assert.throws(
    () => distroDrafts("debian", 'version,eol,eol-lts\n"12",a,b', today),
    /Unexpected distro-info-data row/,
  );
  assert.throws(() => distroDrafts("alpine", "{}", today), /Missing Alpine release branches/);
  assert.throws(() => supportedDistroLines("alpine", "{}", today), /Missing Alpine/);
});

test("each distro importer fetches its own source and stamps the run date", async () => {
  assert.deepEqual(
    distroImporters.map(({ id }) => id),
    ["distro-ubuntu", "distro-debian", "distro-alpine"],
  );
  const ubuntuImporter = distroImporters[0]!;
  const urls: string[] = [];
  const out = await ubuntuImporter.import({
    now: new Date("2026-12-09T08:00:00Z"),
    async fetchText(url) {
      urls.push(url);
      return ubuntu;
    },
  });
  assert.deepEqual(urls, [distroSources.ubuntu.url]);
  assert.deepEqual(out.notes, []);
  assert.deepEqual(
    out.rules.map(({ id }) => id),
    ["container.host-ubuntu.eol-22.04", "container.host-ubuntu.eol-26.04", "container.host-ubuntu.eol-28.04"],
  );
});
