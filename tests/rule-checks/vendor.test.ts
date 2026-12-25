import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { test } from "node:test";
import type { RegistryV2Rule } from "../../src/registry.js";
import type { Capture } from "../../tools/rule-checks/machine/claim.js";
import {
  documentedVendorPhases,
  documentedVendorSuccessor,
  vendorClaim,
} from "../../tools/rule-checks/machine/vendor.js";

const today = "2026-12-07";

function rule(
  purl: string,
  vers: string,
  event: RegistryV2Rule["event"],
  urls: string[],
  extra: Partial<RegistryV2Rule> = {},
): RegistryV2Rule {
  return {
    id: "fixture.rule",
    ecosystem: "generic",
    purl,
    vers,
    event,
    title: "Fixture",
    summary: "Fixture rule.",
    severity: "low",
    sources: urls.map((url) => ({ title: url, url, accessedAt: today })),
    provenance: { observedAt: today, reviewedAt: today, reviewer: "fixture", method: "manual" },
    ...extra,
  } as RegistryV2Rule;
}

function capture(url: string, body: string): Capture {
  return { url, body, sha256: createHash("sha256").update(body).digest("hex"), at: today };
}

const table = (headers: string[], rows: string[][]) =>
  `<table><tr>${headers.map((header) => `<th>${header}</th>`).join("")}</tr>${rows
    .map((row) => `<tr>${row.map((cell) => `<td>${cell}</td>`).join("")}</tr>`)
    .join("")}</table>`;

const captures = (...items: Capture[]) => new Map(items.map((item) => [item.url, item]));

const lambdaRuntimes = "https://docs.aws.amazon.com/lambda/latest/dg/lambda-runtimes.html";
const lambdaPolicy = "https://docs.aws.amazon.com/lambda/latest/dg/runtime-support-policy.html";
const lambdaPage = (date: string) =>
  `<p>functions using that runtime are no longer eligible for technical support</p>${table(
    ["Identifier", "Deprecation date"],
    [
      ["python3.9", date],
      ["python3.13", "Jun 30, 2029"],
    ],
  )}`;

test("a Lambda runtime deadline must agree between the policy and the runtime inventory", () => {
  const lambda = rule("pkg:generic/aws-lambda-runtime/python3.9", "vers:npm/*", "end-of-support", [
    lambdaPolicy,
    lambdaRuntimes,
  ]);
  const withDeadline = { ...lambda, deadline: "2026-12-15" };
  const both = captures(
    capture(lambdaPolicy, lambdaPage("Dec 15, 2026")),
    capture(lambdaRuntimes, lambdaPage("Dec 15, 2026")),
  );
  const claim = vendorClaim(withDeadline, {}, both);
  assert.deepEqual(
    { date: claim.date, authoritative: claim.authoritative, location: claim.location },
    { date: true, authoritative: true, location: `${lambdaPolicy} and ${lambdaRuntimes}` },
  );
  const stale = vendorClaim({ ...withDeadline, deadline: "2026-12-16" }, {}, both);
  assert.equal(stale.date, false);
  const disagree = captures(
    capture(lambdaPolicy, lambdaPage("Dec 15, 2026")),
    capture(lambdaRuntimes, lambdaPage("Jan 15, 2027")),
  );
  assert.ok(vendorClaim(withDeadline, {}, disagree).reason);
  const noPolicySentence = captures(capture(lambdaPolicy, table(["Identifier", "Deprecation date"], [])));
  assert.ok(vendorClaim(withDeadline, {}, noPolicySentence).reason);
  assert.ok(vendorClaim({ ...withDeadline, event: "removed" }, {}, both).reason);
  assert.ok(vendorClaim(lambda, {}, both).reason);

  const successor = "pkg:generic/aws-lambda-runtime/python3.13";
  const cited = captures(capture(lambdaRuntimes, lambdaPage("Dec 15, 2026")));
  assert.equal(documentedVendorSuccessor(lambda, successor, undefined, today, cited), true);
  assert.equal(documentedVendorSuccessor(lambda, successor, "vers:npm/>=1", today, cited), false);
  assert.equal(
    documentedVendorSuccessor(lambda, "pkg:generic/aws-lambda-runtime/missing", undefined, today, cited),
    false,
  );
});

const functionsUrl = "https://cloud.google.com/functions/docs/runtime-support";
const appEngineUrl = "https://cloud.google.com/appengine/docs/standard/lifecycle/support-schedule";

test("Google Cloud Functions end of life is read from the decommission column", () => {
  const fn = rule("pkg:generic/google-cloud-functions-runtime/python39", "vers:npm/*", "end-of-life", [functionsUrl]);
  const page = capture(
    functionsUrl,
    table(
      ["Runtime ID", "Deprecation", "Decommission"],
      [
        ["python39", "Oct 1, 2025", "Jan 30, 2027"],
        ["python313", "Oct/Nov 2030", "Oct 2031"],
        ["python312", "Oct 1, 2030", "Oct 2031"],
      ],
    ),
  );
  const claim = vendorClaim({ ...fn, deadline: "2027-01-30" }, {}, captures(page));
  assert.equal(claim.date, true);
  assert.match(claim.location ?? "", /python39 \| Decommission: Jan 30, 2027/);
  assert.equal(vendorClaim({ ...fn, deadline: "2027-02-01" }, {}, captures(page)).date, false);
  assert.ok(vendorClaim({ ...fn, deadline: "2027-01-30" }, {}, captures()).reason);

  const successor = (purl: string) => documentedVendorSuccessor(fn, purl, undefined, today, captures(page));
  assert.equal(successor("pkg:generic/google-cloud-functions-runtime/python312"), true);
  assert.equal(successor("pkg:generic/google-cloud-functions-runtime/python313"), true);
  assert.equal(successor("pkg:generic/google-cloud-functions-runtime/python39"), false);
  assert.equal(
    documentedVendorSuccessor(
      fn,
      "pkg:generic/google-cloud-functions-runtime/python312",
      "vers:npm/>=1",
      today,
      captures(page),
    ),
    false,
  );
  assert.equal(
    documentedVendorSuccessor(fn, "pkg:generic/google-cloud-functions-runtime/python312", undefined, today, captures()),
    false,
  );
  const appEngine = rule("pkg:generic/google-appengine-runtime/python39", "vers:npm/*", "end-of-life", [appEngineUrl]);
  const schedule = capture(
    appEngineUrl,
    table(
      ["Runtime ID", "End of support"],
      [
        ["python312", "Oct 31, 2028"],
        ["python27", "Jan 1, 2020"],
      ],
    ),
  );
  assert.equal(
    documentedVendorSuccessor(
      appEngine,
      "pkg:generic/google-appengine-runtime/python312",
      undefined,
      today,
      captures(schedule),
    ),
    true,
  );
  assert.equal(
    documentedVendorSuccessor(
      appEngine,
      "pkg:generic/google-appengine-runtime/python27",
      undefined,
      today,
      captures(schedule),
    ),
    false,
  );
});

const postgresUrl = "https://www.postgresql.org/support/versioning/";

test("PostgreSQL major end of life is read from the final release column and successors from the support column", () => {
  const pg = rule("pkg:generic/postgresql", "vers:semver/>=12.0.0|<13.0.0", "end-of-life", [postgresUrl], {
    deadline: "2024-11-14",
  });
  const page = capture(
    postgresUrl,
    table(
      ["Version", "Supported", "Final Release"],
      [
        ["12", "No", "Nov 14, 2024"],
        ["16", "Yes", "Nov 9, 2028"],
        ["11", "No", "Nov 9, 2023"],
      ],
    ),
  );
  const claim = vendorClaim(pg, {}, captures(page));
  assert.equal(claim.date, true);
  assert.equal(vendorClaim({ ...pg, deadline: "2024-11-15" }, {}, captures(page)).date, false);
  assert.ok(vendorClaim({ ...pg, vers: "vers:semver/>=12.0.0|<14.0.0" }, {}, captures(page)).reason);
  const intdot = { ...pg, vers: "vers:intdot/>=12|<13", purl: "pkg:docker/library/postgres" };
  assert.equal(vendorClaim(intdot, {}, captures(page)).date, true);

  const succeed = (range: string, source = captures(page)) =>
    documentedVendorSuccessor(pg, "pkg:generic/postgresql", range, today, source);
  assert.equal(succeed("vers:semver/>=16.0.0|<17.0.0"), true);
  assert.equal(succeed("vers:semver/>=11.0.0|<12.0.0"), false);
  assert.equal(succeed("vers:semver/>=12.0.0|<13.0.0"), false);
  assert.equal(succeed("vers:semver/>=16.0.0|<19.0.0"), false);
  assert.equal(succeed("vers:semver/>=16.0.0|<17.0.0", captures()), false);
});

const phpPolicy = "https://www.php.net/supported-versions.php";
const phpRetired = "https://www.php.net/eol.php";

test("PHP branch phases agree with the supported and retired version tables", () => {
  const policy = capture(
    phpPolicy,
    table(
      ["Branch", "Active Support Until", "Security Support Until"],
      [
        ["8.2", "Dec 31, 2024", "Dec 31, 2026"],
        ["8.4", "Dec 31, 2026", "Dec 31, 2028"],
      ],
    ),
  );
  const retired = capture(phpRetired, table(["Branch", "Date"], [["7.4", "Nov 28, 2022"]]));
  const range = "vers:semver/>=8.2.0|<8.3.0";
  const active = rule("pkg:generic/php", range, "end-of-active-support", [phpPolicy], {
    id: "php.active",
    deadline: "2024-12-31",
  });
  const security = rule("pkg:generic/php", range, "scheduled-end-of-life", [phpPolicy], {
    id: "php.security",
    deadline: "2026-12-31",
  });
  const all = captures(policy, retired);
  assert.equal(vendorClaim(active, {}, all).date, true);
  assert.equal(vendorClaim(security, {}, all).date, true);
  assert.equal(documentedVendorPhases(active, security, all), true);
  assert.equal(documentedVendorPhases(security, active, all), true);
  assert.equal(documentedVendorPhases(active, { ...security, deadline: "2024-12-01" }, all), false);
  assert.equal(documentedVendorPhases(active, { ...security, vers: "vers:semver/>=8.4.0|<8.5.0" }, all), false);
  assert.equal(documentedVendorPhases(active, { ...security, purl: "pkg:generic/other" }, all), false);

  const eol = rule("pkg:generic/php", "vers:semver/>=7.4.0|<7.5.0", "end-of-life", [phpRetired, phpPolicy], {
    deadline: "2022-11-28",
  });
  assert.equal(vendorClaim(eol, {}, captures(retired)).date, true);
  const conflicting = capture(phpPolicy, table(["Branch", "Security Support Until"], [["7.4", "Dec 31, 2030"]]));
  assert.ok(vendorClaim(eol, {}, captures(retired, conflicting)).reason);
  assert.ok(vendorClaim({ ...eol, event: "deprecated" }, {}, captures(retired)).reason);
  assert.ok(vendorClaim({ ...eol, vers: "vers:semver/>=7.0.0|<8.0.0" }, {}, captures(retired)).reason);

  const succeed = (next: string, today2 = today) =>
    documentedVendorSuccessor(active, "pkg:generic/php", next, today2, all);
  assert.equal(succeed("vers:semver/>=8.4.0|<8.5.0"), true);
  assert.equal(succeed("vers:semver/>=8.4.0|<8.5.0", "2030-01-01"), false);
  assert.equal(succeed(range), false);
  assert.equal(succeed("vers:semver/>=8.9.0|<8.10.0"), false);
});

const dotnetIndex = "https://raw.githubusercontent.com/dotnet/core/main/release-notes/releases-index.json";
const appPolicy = "https://learn.microsoft.com/en-us/azure/app-service/language-support-policy";
const appQuickstart = "https://learn.microsoft.com/en-us/azure/app-service/quickstart-dotnetcore";
const efSupport =
  "https://raw.githubusercontent.com/dotnet/EntityFramework.Docs/live/entity-framework/efcore-and-ef6/support.md";

const channel = (version: string, phase: string, eol: string, runtime = `${version}.5`) => ({
  "channel-version": version,
  "support-phase": phase,
  "eol-date": eol,
  "latest-runtime": runtime,
  "latest-release-date": "2026-11-12",
});

test("dotnet, App Service and Entity Framework support claims read the release index and policy pages", () => {
  const index = capture(
    dotnetIndex,
    JSON.stringify({
      "releases-index": [
        channel("6.0", "eol", "2024-11-12", "6.0.36"),
        channel("8.0", "active", "2026-12-15", "8.0.11"),
        channel("9.0", "maintenance", "2027-05-12", "9.0.2"),
        channel("9.0", "maintenance", "2027-05-12", "9.0.2"),
        channel("10.0", "active", "2029-11-14", "10.0.1"),
      ],
    }),
  );
  const dotnet = rule("pkg:generic/dotnet", "vers:semver/>=8.0.0|<8.1.0", "end-of-support", [dotnetIndex], {
    deadline: "2026-12-15",
  });
  assert.equal(vendorClaim(dotnet, {}, captures(index)).date, true);
  assert.equal(vendorClaim({ ...dotnet, deadline: "2026-12-16" }, {}, captures(index)).date, false);
  const eolRule = { ...dotnet, vers: "vers:semver/>=6.0.0|<6.1.0", deadline: "2024-11-12" };
  assert.equal(vendorClaim(eolRule, {}, captures(index)).date, true);
  assert.ok(vendorClaim({ ...eolRule, event: "scheduled-end-of-life" }, {}, captures(index)).reason);
  assert.ok(vendorClaim({ ...dotnet, vers: "vers:semver/>=7.0.0|<7.1.0" }, {}, captures(index)).reason);

  const succeed = (range: string) =>
    documentedVendorSuccessor(dotnet, "pkg:generic/dotnet", range, today, captures(index));
  assert.equal(succeed("vers:semver/>=10.0.0|<11.0.0"), true);
  assert.equal(succeed("vers:semver/>=6.0.0|<7.0.0"), false);
  assert.equal(succeed("vers:semver/>=8.0.0|<10.0.0"), false);

  const app = rule("pkg:generic/azure-app-service/dotnet", "vers:semver/>=6.0.0|<7.0.0", "end-of-support", [
    appPolicy,
    dotnetIndex,
    appQuickstart,
  ]);
  const withDeadline = { ...app, deadline: "2024-11-12" };
  const policy = capture(
    appPolicy,
    "<p>App Service follows community support timelines for the lifecycle of the runtime.</p>",
  );
  assert.equal(vendorClaim(withDeadline, {}, captures(index, policy)).authoritative, true);
  assert.ok(vendorClaim({ ...withDeadline, deadline: "2025-01-01" }, {}, captures(index, policy)).reason);
  assert.ok(vendorClaim(withDeadline, {}, captures(index)).reason);

  const quickstart = capture(appQuickstart, "<p>az webapp config set --linux-fx-version DOTNETCORE:10.0</p>");
  const appSucceed = (range: string, ...extra: Capture[]) =>
    documentedVendorSuccessor(app, "pkg:generic/azure-app-service/dotnet", range, today, captures(index, ...extra));
  assert.equal(appSucceed("vers:semver/>=10.0.0|<11.0.0", quickstart), true);
  assert.equal(appSucceed("vers:semver/>=8.0.0|<9.0.0", quickstart), false);
  assert.equal(appSucceed("vers:semver/>=10.0.0|<11.0.0"), false);
  assert.equal(appSucceed("vers:other/10", quickstart), false);

  const ef = rule("pkg:nuget/EntityFramework", "vers:nuget/>=6.3.0|<6.4.0-0", "end-of-support", [efSupport]);
  const support = capture(efSupport, "Versions 6.1, 6.2 and 6.3 are no longer supported.\n");
  const efClaim = vendorClaim(ef, {}, captures(support));
  assert.equal(efClaim.authoritative, true);
  assert.match(efClaim.location ?? "", /Entity Framework 6\.3 is no longer supported/);
  assert.ok(vendorClaim({ ...ef, vers: "vers:nuget/>=6.4.0|<6.5.0-0" }, {}, captures(support)).reason);
  assert.ok(vendorClaim({ ...ef, vers: "vers:nuget/>=6.3.0|<6.9.0-0" }, {}, captures(support)).reason);
  assert.ok(vendorClaim({ ...ef, deadline: "2020-01-01" }, {}, captures(support)).reason);
});

const nodeSchedule = "https://raw.githubusercontent.com/nodejs/Release/main/schedule.json";
const rubyBranches = "https://www.ruby-lang.org/en/downloads/branches/";
const susePolicy = "https://www.suse.com/lifecycle/";
const alpinePolicy = "https://alpinelinux.org/releases/";
const redisPolicy = "https://redis.io/docs/latest/operate/oss_and_stack/install/version-mgmt/";

test("documented successors for Node.js and Ruby need a supported, already released line", () => {
  const node = rule("pkg:github/nodejs/node", "vers:semver/>=18.0.0|<19.0.0", "end-of-life", [nodeSchedule]);
  const schedule = capture(
    nodeSchedule,
    JSON.stringify({
      v22: { lts: "2024-10-29", end: "2027-04-30" },
      v24: { lts: "2027-10-28", end: "2028-04-30" },
      v20: { lts: "2023-10-24", end: "2026-04-30" },
    }),
  );
  const succeed = (range: string, source = captures(schedule)) =>
    documentedVendorSuccessor(node, "pkg:github/nodejs/node", range, today, source);
  assert.equal(succeed("vers:semver/>=22.0.0|<23.0.0"), true);
  assert.equal(succeed("vers:semver/>=24.0.0|<25.0.0"), false);
  assert.equal(succeed("vers:semver/>=20.0.0|<21.0.0"), false);
  assert.equal(succeed("vers:semver/>=22.0.0|<24.0.0"), false);
  assert.equal(succeed("vers:semver/>=22.0.0|<23.0.0", captures(capture(nodeSchedule, "not json"))), false);
  assert.equal(succeed("vers:semver/>=22.0.0|<23.0.0", captures()), false);

  const ruby = rule("pkg:github/ruby/ruby", "vers:gem/>=3.1.0|<3.2.0", "end-of-life", [rubyBranches]);
  const page = capture(
    rubyBranches,
    "<p>Ruby 3.4 status: normal maintenance release date: 2024-12-25</p><p>Ruby 3.5 status: preview release date: 2026-12-25</p>",
  );
  const next = (range: string) => documentedVendorSuccessor(ruby, "pkg:github/ruby/ruby", range, today, captures(page));
  assert.equal(next("vers:gem/>=3.4.0|<3.5.0"), true);
  assert.equal(next("vers:gem/>=3.5.0|<3.6.0"), false);
  assert.equal(next("vers:gem/>=3.1.0|<3.2.0"), false);
  assert.equal(next("vers:semver/>=3.4.0|<3.5.0"), false);
});

test("documented successors for SLES, Alpine and Redis read their lifecycle tables", () => {
  const sles = rule("pkg:generic/sles", "vers:semver/>=15.0.0|<15.1.0", "end-of-life", [susePolicy]);
  const suse = capture(
    susePolicy,
    table(
      ["Releases", "FCS Date", "General Ends"],
      [
        ["SUSE Linux Enterprise Server 16.0", "Nov 4, 2025", "Nov 30, 2027"],
        ["SUSE Linux Enterprise Server 16.1", "Nov 4, 2028", "Nov 30, 2030"],
      ],
    ),
  );
  const slesNext = (range: string) => documentedVendorSuccessor(sles, "pkg:generic/sles", range, today, captures(suse));
  assert.equal(slesNext("vers:semver/>=16.0.0|<16.1.0"), true);
  assert.equal(slesNext("vers:semver/>=16.1.0|<16.2.0"), false);
  assert.equal(slesNext("vers:semver/>=15.4.0|<15.5.0"), false);

  const alpine = rule("pkg:generic/alpine", "vers:semver/>=3.17.0|<3.18.0", "end-of-life", [alpinePolicy]);
  const alpinePage = capture(
    alpinePolicy,
    table(
      ["Branch", "Support level", "End of support"],
      [
        ["v3.21", "main and community", "Nov 1, 2026"],
        ["v3.22", "main and community", "May 1, 2027"],
        ["v3.23", "unsupported", "May 1, 2028"],
      ],
    ),
  );
  const alpineNext = (range: string) =>
    documentedVendorSuccessor(alpine, "pkg:generic/alpine", range, today, captures(alpinePage));
  assert.equal(alpineNext("vers:semver/>=3.22.0|<3.23.0"), true);
  assert.equal(alpineNext("vers:semver/>=3.21.0|<3.22.0"), false);
  assert.equal(alpineNext("vers:semver/>=3.23.0|<3.24.0"), false);
  assert.equal(alpineNext("vers:semver/>=3.17.0|<3.18.0"), false);

  const redis = rule("pkg:github/redis/redis", "vers:semver/>=6.0.0|<6.1.0", "end-of-life", [redisPolicy]);
  const redisPage = capture(
    redisPolicy,
    table(
      ["Version", "Status", "EOL Date"],
      [
        ["Redis 8.0", "GA", "May 1, 2028"],
        ["Redis 7.0", "EOL", "May 1, 2026"],
      ],
    ),
  );
  const redisNext = (range: string) =>
    documentedVendorSuccessor(redis, "pkg:github/redis/redis", range, today, captures(redisPage));
  assert.equal(redisNext("vers:semver/>=8.0.0|<8.1.0"), true);
  assert.equal(redisNext("vers:semver/>=7.0.0|<7.1.0"), false);
});

test("an Azure Pipelines macOS image successor must be a listed image row", () => {
  const url = "https://learn.microsoft.com/en-us/azure/devops/pipelines/agents/hosted?view=azure-devops";
  const image = rule("pkg:generic/azure-pipelines/macos-image", "vers:intdot/13", "end-of-support", [url]);
  const page = capture(
    url,
    "<table><tr><td>macOS 15 Sequoia macOS-15 macOS-15 Link</td></tr><tr><td>macOS 14 Sonoma macOS-14 macOS-14 Link</td></tr></table>",
  );
  const next = (range: string) =>
    documentedVendorSuccessor(image, "pkg:generic/azure-pipelines/macos-image", range, today, captures(page));
  assert.equal(next("vers:intdot/14"), true);
  assert.equal(next("vers:intdot/16"), false);
  assert.equal(next("vers:intdot/13"), false);
});

test("only Rails may write end-of-life with hyphens", () => {
  const url = "https://example.com/policy";
  const page = captures(capture(url, "<p>It will reach its end-of-life. 8.0.x - Supported until January 31, 2027</p>"));
  const locators = {
    [url]: [
      {
        kind: "text-near" as const,
        pattern: "It will reach .{0,100}?{line} - Supported until ([A-Za-z]+ \\d{1,2}, \\d{4})",
        targets: [{ ruleId: "fixture.rule", line: "8.0.x" }],
      },
    ],
  };
  const claimFor = (purl: string) =>
    vendorClaim(
      rule(purl, "vers:gem/>=8.0.0|<8.1.0", "scheduled-end-of-life", [url], { deadline: "2027-01-31" }),
      locators,
      page,
    );
  assert.equal(claimFor("pkg:gem/rails").date, true);
  assert.ok(claimFor("pkg:gem/other").reason);
});

test("a vendor month supports only its last day, and a Python successor must be a released, supported line", () => {
  const url = new URL("versions/", "https://devguide.python.org/").href;
  const body =
    "<table><tr><th>Branch</th><th>First release</th><th>End of life</th></tr>" +
    "<tr><td>3.12</td><td>2023-10-02</td><td>2028-10</td></tr></table>";
  const rule = {
    id: "python.runtime.eol-3.11",
    purl: "pkg:github/python/cpython",
    vers: "vers:pypi/>=3.11|<3.12",
    event: "scheduled-end-of-life",
    provenance: {},
    sources: [{ url }],
  } as unknown as RegistryV2Rule;
  const captures = new Map([[url, { url, body, sha256: "", at: "2026-12-24" }]]);
  const next = (range: string, today: string) => documentedVendorSuccessor(rule, rule.purl, range, today, captures);
  assert.equal(next("vers:pypi/>=3.12|<3.13", "2026-12-24"), true);
  assert.equal(next("vers:pypi/>=3.12|<3.13", "2028-11-01"), false);
  assert.equal(next("vers:pypi/>=3.12|<3.13", "2023-10-01"), false);
  assert.equal(next("vers:pypi/>=3.13|<3.14", "2026-12-24"), false);
  assert.equal(next("vers:pypi/>=3.12|<3.14", "2026-12-24"), false);

  const dated = { ...rule, id: "x", vers: "vers:pypi/>=3.12|<3.13", endOfLifeMonth: "2028-10" };
  const locators = {
    [url]: [
      {
        kind: "html-table" as const,
        lineHeader: "Branch",
        dateHeader: "End of life",
        targets: [{ ruleId: "x", line: "3.12" }],
      },
    ],
  };
  const date = (deadline: string, endOfLifeMonth?: string) =>
    vendorClaim({ ...dated, deadline, endOfLifeMonth } as RegistryV2Rule, locators, captures).date;
  assert.equal(date("2028-10-31", "2028-10"), true);
  assert.equal(date("2028-10-30", "2028-10"), false);
  assert.equal(date("2028-10-31"), false);
});

test("an EF Core line has ended only when its table row says Expired on the rule's day", () => {
  const url = "https://learn.microsoft.com/en-us/ef/core/what-is-new/";
  const page = captures(
    capture(
      url,
      table(
        ["Release", "Supported until"],
        [
          ["EF Core 7.0", "Expired May 14, 2024"],
          ["EF Core 1.0", "Expired June 27 2019"],
          ["EF Core 10.0", "November 10, 2028"],
        ],
      ),
    ),
  );
  const line = (major: number, deadline: string) =>
    rule(
      "pkg:nuget/Microsoft.EntityFrameworkCore",
      `vers:nuget/>=${major}.0.0|<${major}.1.0-0`,
      "end-of-support",
      [url],
      {
        deadline,
      },
    );
  assert.equal(vendorClaim(line(7, "2024-05-14"), {}, page).date, true);
  assert.equal(vendorClaim(line(1, "2019-06-27"), {}, page).date, true);
  assert.equal(vendorClaim(line(7, "2024-05-15"), {}, page).date, false);
  assert.ok(vendorClaim(line(10, "2028-11-10"), {}, page).reason);
  assert.ok(vendorClaim(line(6, "2024-05-14"), {}, page).reason);
});

test("a Spring Framework line takes its open-source support end from the generations API", () => {
  const url = "https://api.spring.io/projects/spring-framework/generations";
  const api = captures(
    capture(url, JSON.stringify({ _embedded: { generations: [{ name: "6.1.x", ossSupportEndDate: "2025-06-30" }] } })),
  );
  const line = (minor: number, deadline: string) =>
    rule(
      "pkg:maven/org.springframework/spring-core",
      `vers:maven/>=6.${minor}.0|<6.${minor + 1}.0-alpha`,
      "end-of-support",
      [url],
      { deadline },
    );
  assert.equal(vendorClaim(line(1, "2025-06-30"), {}, api).date, true);
  assert.equal(vendorClaim(line(1, "2025-07-31"), {}, api).date, false);
  assert.ok(vendorClaim(line(3, "2025-06-30"), {}, api).reason);
  assert.ok(vendorClaim(line(1, "2025-06-30"), {}, captures(capture(url, "<html>"))).reason);
});
