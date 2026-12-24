import assert from "node:assert/strict";
import { test } from "node:test";
import { distroDrafts, distroImporters, distroSources, supportedDistroLines } from "../../tools/importers/distros.js";
import { ImporterError } from "../../tools/importers/types.js";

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

test("successor ranges must include a supported line outside the original distro range", async () => {
  const { vendorDistroSuccessor, vendorFeedClaim } = await import("../../tools/rule-checks/machine/vendor-feed.js");
  const { rule: base } = await import("../fixtures/lifecycle-rule.js");
  const body =
    "version,release,eol,eol-server\n22.04,2022-04-01,2027-04-01,2027-04-01\n24.04,2024-04-01,2029-04-01,2029-04-01";
  const [first, second] = distroDrafts("ubuntu", body, day);
  const rule = { ...base, ...first! };
  const url = distroSources.ubuntu.url;
  const captures = new Map([[url, { url, body, sha256: "", at: day }]]);
  assert.ok(vendorFeedClaim(rule, captures)?.authoritative);
  assert.ok(vendorDistroSuccessor(rule, second!.vers, day, captures));
  assert.ok(!vendorDistroSuccessor(rule, rule.vers, day, captures));
  assert.ok(!vendorDistroSuccessor(rule, second!.vers, day, new Map()));
  captures.get(url)!.body = "broken";
  assert.ok(!vendorDistroSuccessor(rule, second!.vers, day, captures));
  assert.equal(vendorFeedClaim(rule, captures), undefined);
});

test("vendor phase pairs require distinct ordered deadlines for the same range", async () => {
  const { vendorPhasePair } = await import("../../tools/importers/vendor-lines.js");
  const { rule } = await import("../fixtures/lifecycle-rule.js");
  const first = {
    ...rule,
    purl: "pkg:generic/debian",
    event: "end-of-active-support" as const,
    deadline: "2026-01-01",
  };
  const last = { ...first, event: "end-of-life" as const, deadline: "2027-01-01" };
  assert.ok(vendorPhasePair(last, first));
  assert.ok(vendorPhasePair({ ...first, purl: "pkg:gem/rails" }, { ...last, purl: "pkg:gem/rails" }));
  assert.ok(!vendorPhasePair(first, { ...last, deadline: first.deadline }));
  const rails = { ...first, purl: "pkg:gem/rails" };
  assert.ok(vendorPhasePair(rails, { ...last, purl: rails.purl, deadline: rails.deadline }));
  assert.ok(!vendorPhasePair(rails, rails));
  const purl = "pkg:generic/aws-rds/postgres";
  assert.ok(
    vendorPhasePair({ ...first, purl, event: "end-of-support" }, { ...last, purl, event: "end-of-extended-support" }),
  );
  assert.ok(!vendorPhasePair({ ...first, purl: "pkg:generic/other" }, { ...last, purl: "pkg:generic/other" }));
});
