import assert from "node:assert/strict";
import { test } from "node:test";
import {
  day,
  inspectArchived,
  inspectAzureDatabase,
  inspectFunctionRuntime,
  inspectCorretto,
  inspectEnvoy,
  inspectFreebsd,
  inspectFunctions,
  inspectGodot,
  inspectHelm,
  inspectLua,
  inspectRunner,
  inspectTable,
  line,
  verifyDistro,
  verifyScattered,
  inspectAlma,
  inspectWindows,
} from "../../tools/precision/verify-scattered.js";
import type { RegistryV2Rule } from "../../src/registry.js";

const rule = (purl: string, vers: string, event: string, deadline?: string, url = "https://example.org") =>
  ({
    purl,
    vers: "vers:" + vers,
    event,
    deadline,
    sources: [{ url }],
    provenance: { reviewedAt: "2026-01-02" },
  }) as RegistryV2Rule;
const table = (...rows: string[][]) =>
  "<table>" + rows.map((row) => "<tr>" + row.map((cell) => "<td>" + cell).join("")).join("") + "</table>";

test("dates and release lines", () => {
  assert.equal(day("Feb 2028"), "2028-02-29");
  assert.equal(day("31 Mar 2027"), "2027-03-31");
  assert.equal(day("12/3/24"), "2024-12-03");
  assert.equal(day("Indefinite 2030"), undefined);
  const of = (range: string) => line(rule("pkg:generic/x", range, "end-of-life"));
  assert.equal(of("semver/>=17.0.0|<18.0.0-0"), "17");
  assert.equal(of("intdot/>=9.0|<9.1"), "9.0");
  assert.equal(of("semver/>=1.12.0|<1.13.0"), "1.12");
  assert.equal(of("semver/>=8.0.0|<11.0.0"), undefined);
});

test("vendor tables need the line's own date in the claimed column", () => {
  const oracle = "https://www.oracle.com/java/technologies/java-se-support-roadmap.html";
  const page = table(
    ["Release", "Premier Support Until", "Extended Support Until"],
    ["9 - 10 (non-LTS)", "March 2018 - September 2018", "Not Available"],
    ["11 (LTS)", "September 2023", "January 2032"],
  );
  const jdk = rule(
    "pkg:generic/oracle-jdk",
    "semver/>=11.0.0|<12.0.0-0",
    "end-of-active-support",
    "2023-09-30",
    oracle,
  );
  assert.equal(inspectTable(jdk, page), "agree");
  assert.equal(inspectTable({ ...jdk, deadline: "2032-01-31" }, page), "disagree");
  assert.equal(inspectTable({ ...jdk, event: "end-of-extended-support", deadline: "2032-01-31" }, page), "agree");
  assert.equal(inspectTable({ ...jdk, event: "removed" }, page), undefined);
  assert.equal(inspectTable({ ...jdk, purl: "pkg:generic/java" }, page), undefined);
  assert.equal(inspectTable({ ...jdk, vers: "vers:semver/>=9.0.0|<10.0.0-0" }, page), undefined);
});

test("single-purpose pages", () => {
  const bsd = rule("pkg:generic/freebsd", "semver/14.3.0-RELEASE|14.3.0", "end-of-life", "2026-06-30");
  const releases = table(["Release", "EoL"], ["14.3-RELEASE", "June 30, 2026"]);
  assert.equal(inspectFreebsd(bsd, releases), "agree");
  assert.equal(inspectFreebsd(bsd, releases.replace("June 30", "June 29")), "disagree");

  const corretto = rule("pkg:generic/amazon-corretto", "semver/>=26.0.0|<27.0.0-0", "end-of-life", "2026-10-31");
  const faq = "<p><b>Corretto 26 (FR)</b></p><ul><li>End of Life: October 2026</li></ul>";
  assert.equal(inspectCorretto(corretto, faq), "agree");
  assert.equal(inspectCorretto({ ...corretto, vers: "vers:semver/>=2.0.0|<3.0.0-0" }, faq), undefined);

  const gcf = rule("pkg:generic/google-cloud-functions-runtime/nodejs20", "semver/*", "end-of-life", "2026-10-30");
  const runtimes = table(
    ["Runtime", "Generation", "Runtime ID", "Deprecation", "Decommission"],
    ["Node.js 20", "1st", "nodejs20", "2026-04-30", "2026-10-30"],
  );
  assert.equal(inspectFunctions(gcf, runtimes), "agree");
  assert.equal(inspectFunctions({ ...gcf, deadline: "2026-04-30" }, runtimes), "disagree");

  const envoy = rule("pkg:generic/envoy", "semver/>=1.12.0|<1.13.0", "end-of-life", "2020-10-31");
  const releasesMd = "| Version | Actual | End of Life |\n| 1.12.0 | 2019/10/31 | 2020/10/31 |";
  assert.equal(inspectEnvoy(envoy, releasesMd), "agree");
  assert.equal(inspectEnvoy({ ...envoy, deadline: "2019-10-31" }, releasesMd), "disagree");

  const godot = rule("pkg:github/godotengine/godot", "semver/>=3.3.0-stable|<3.4.0-0", "end-of-life");
  const policy = table(["Version", "Support level"], ["Godot 3.3", "No longer supported (last update: 3.3.4)."]);
  assert.equal(inspectGodot(godot, policy), "agree");
  assert.equal(inspectGodot(godot, policy.replace("No longer supported", "Receives fixes")), "disagree");

  const lua = rule("pkg:generic/lua", "semver/>=5.4.0|<5.5.0-0", "end-of-life");
  const versions = '<H2><A NAME="5.4">Lua 5.4</A></H2>There will be no further releases of Lua 5.4.';
  assert.equal(inspectLua(lua, versions), "agree");
  assert.equal(inspectLua(lua, versions.replace("no further", "further")), undefined);
});

test("an archived action needs its own page to say so", () => {
  const action = rule("pkg:github/a/b", "semver/*", "end-of-life");
  const meta = '<meta name="octolytics-dimension-repository_nwo" content="A/B">';
  assert.equal(inspectArchived(action, meta + "This repository was archived by the owner on Oct 13, 2023."), "agree");
  assert.equal(inspectArchived(action, meta + '{"isArchived":false}'), "disagree");
  assert.equal(inspectArchived(action, meta.replace("A/B", "c/d") + '{"isArchived":false}'), undefined);
});

test("a Helm chart is judged by its newest stable version, not another chart's", () => {
  const chart = rule("pkg:generic/helm-chart/repo/one", "semver/*", "deprecated");
  const index =
    "entries:\n  one:\n  - apiVersion: v2\n    dependencies:\n    - name: x\n      version: 99.0.0\n    version: 2.0.0\n" +
    "  - deprecated: true\n    version: 10.0.0\n  two:\n  - deprecated: true\n    version: 50.0.0\n";
  assert.equal(inspectHelm(chart, index), "agree");
  assert.equal(inspectHelm(chart, index.replace("deprecated: true\n    version: 10", "version: 10")), "disagree");
  assert.equal(inspectHelm({ ...chart, vers: "vers:semver/2.0.0" }, index), "disagree");
});

test("a runner retirement needs the image in the headline and a dated retirement sentence", () => {
  const runner = rule("pkg:generic/github-runner/ubuntu-22.04-arm", "semver/*", "scheduled-end-of-life", "2027-04-17");
  const issue = (headline: string, articleBody: string) =>
    '<script type="application/ld+json">' + JSON.stringify({ headline, articleBody }) + "</script>";
  const body = "Deprecation: September 17th, 2026\nRetirement: April 17th,, 2027";
  assert.equal(inspectRunner(runner, issue("The Ubuntu 22 images", body)), "agree");
  assert.equal(inspectRunner({ ...runner, deadline: "2026-09-17" }, issue("The Ubuntu 22 images", body)), "disagree");
  assert.equal(inspectRunner(runner, issue("The Ubuntu 24 images", body)), undefined);
  const full = { ...runner, purl: "pkg:generic/github-runner/ubuntu-20.04", deadline: "2025-04-15" };
  const headline = "The Ubuntu 20.04 image will be fully unsupported by 2025-04-15";
  assert.equal(inspectRunner(full, issue(headline, "")), "agree");
});

test("distro rules need the release date and every version in that release's records", async () => {
  const distro = {
    ...rule("pkg:apk/alpine/apt", "apk/1.2-r0", "end-of-life", "2027-05-01"),
    title: "apt packages for Alpine Linux 3.23 community end of life on 2027-05-01",
    sources: [{ url: "dates" }, { url: "x/3.23-stable/community/apt/APKBUILD", archiveUrl: "records" }],
  } as RegistryV2Rule;
  const pages: Record<string, string> = {
    dates: JSON.stringify({
      release_branches: [
        { rel_branch: "v3.23", eol_date: "2027-11-01", repos: [{ name: "community", eol_date: "2027-05-01" }] },
      ],
    }),
    records: "pkgver=1.2\npkgrel=0\n",
  };
  const read = async (url: string) => pages[url]!;
  assert.equal(await verifyDistro(distro, read), "agree");
  assert.equal(await verifyDistro({ ...distro, vers: "vers:apk/1.2-r0|1.3-r0" }, read), "disagree");
  assert.equal(await verifyDistro({ ...distro, deadline: "2027-11-01" }, read), "disagree");
});

test("dispatch leaves unknown sources and successor claims alone and falls back to the archive", async () => {
  const url = "https://www.lua.org/versions.html";
  const lua = rule("pkg:generic/lua", "semver/>=5.4.0|<5.5.0-0", "end-of-life", undefined, url);
  const page = '<H2><A NAME="5.4">Lua 5.4</A></H2>There will be no further releases of Lua 5.4.';
  const seen: string[] = [];
  const read = async (requested: string) => {
    seen.push(requested);
    if (requested === url) throw Error("Unavailable");
    return page;
  };
  assert.equal(await verifyScattered(lua, read), "agree");
  assert.equal(seen[1], "https://web.archive.org/web/20260102id_/" + url);
  assert.equal(await verifyScattered({ ...lua, replacement: "pkg:generic/x" }, read), undefined);
  assert.equal(await verifyScattered(rule("pkg:generic/lua", "semver/*", "end-of-life"), read), undefined);
});

test("operating system claims follow the vendor's own table, build and phase", () => {
  const rule = (vers: string, event: string, deadline: string) =>
    ({ vers, event, deadline, provenance: { reviewedAt: "2026-12-20" } }) as Parameters<typeof inspectWindows>[0];
  const table = (rows: string[][]) =>
    `<table>${rows.map((r) => `<tr>${r.map((c) => `<td>${c}</td>`).join("")}</tr>`).join("")}</table>`;
  const page = table([
    ["Version", "Start Date", "End Date"],
    ["Version 25H2", "9/30/2025 8:00:00 AM", "10/13/2027 6:59:59 AM"],
  ]);
  const releases = "<h4>Version 25H2 (OS build 26200)</h4>";
  const build = "vers:intdot/>=10.0.26200|<10.0.26201";
  assert.equal(inspectWindows(rule(build, "scheduled-end-of-life", "2027-10-12"), page, releases), "agree");
  assert.equal(inspectWindows(rule(build, "scheduled-end-of-life", "2027-10-13"), page, releases), "disagree");
  assert.equal(inspectWindows(rule(build, "end-of-life", "2027-10-12"), page, releases), "disagree");
  assert.equal(inspectWindows(rule(build, "scheduled-end-of-life", "2027-10-12"), page, ""), undefined);

  const alma = "<p>Version 9 will have active support until 31 May 2027, and security support until 31 May 2032.</p>";
  const nine = "vers:semver/>=9.0.0|<10.0.0";
  assert.equal(inspectAlma(rule(nine, "end-of-active-support", "2027-05-31"), alma), "agree");
  assert.equal(inspectAlma(rule(nine, "scheduled-end-of-life", "2027-05-31"), alma), "disagree");
});

test("an image tag rule needs its published tags and the vendor's date", async () => {
  const azul = "https://www.azul.com/products/azul-support-roadmap/";
  const manifest = "https://example.org/library/azul-zulu";
  const read = async (url: string) =>
    url === manifest
      ? "Tags: 11-jdk-alpine, 11-alpine\n"
      : table(["Java SE Release", "Azul Core"], ["Java 11", "Jan 2032 (13.5 yrs)"]);
  const image = (deadline: string, tags = "11-jdk-alpine") => ({
    ...rule("pkg:docker/library/azul-zulu", "semver/" + tags, "scheduled-end-of-life", deadline, azul),
    sources: [{ url: azul }, { url: manifest }] as RegistryV2Rule["sources"],
  });
  assert.equal(await verifyScattered(image("2032-01-31"), read), "agree");
  assert.equal(await verifyScattered(image("2031-01-31"), read), "disagree");
  assert.equal(await verifyScattered(image("2032-01-31", "11-jre"), read), undefined);
});

test("an Azure database rule needs its end date and a listed successor", () => {
  const page = table(
    ["PostgreSQL Version", "Azure Standard Support End Date"],
    ["PostgreSQL 18", "14-Nov-2030"],
    ["PostgreSQL 17", "8-Nov-2029"],
  );
  const postgres = (deadline: string, next: string) => ({
    ...rule("pkg:generic/azure-database-postgresql", "semver/>=17.0.0|<18.0.0", "scheduled-end-of-life", deadline),
    replacement: `Plan an upgrade to Azure Database for PostgreSQL flexible server ${next}.`,
  });
  assert.equal(inspectAzureDatabase(postgres("2029-11-08", "18"), page), "agree");
  assert.equal(inspectAzureDatabase(postgres("2029-11-09", "18"), page), "disagree");
  assert.equal(inspectAzureDatabase(postgres("2029-11-08", "19"), page), undefined);
});

test("a function runtime successor must be a later runtime of the same family", () => {
  const page = table(
    ["Runtime", "Generation", "Runtime ID", "Deprecation", "Decommission"],
    ["Node.js 24", "Run functions", "nodejs24", "2028-04-30", "2028-10-31"],
    ["Node.js 20", "1st gen", "nodejs20", "2026-04-30", "2026-10-30"],
  );
  const runtime = (deadline: string, replacement: string) => ({
    ...rule("pkg:generic/google-cloud-functions-runtime/nodejs20", "semver/*", "end-of-life", deadline),
    replacement,
  });
  assert.equal(inspectFunctionRuntime(runtime("2026-10-30", "nodejs24"), page), "agree");
  assert.equal(inspectFunctionRuntime(runtime("2026-10-31", "nodejs24"), page), "disagree");
  assert.equal(inspectFunctionRuntime(runtime("2026-10-30", "nodejs24 or nodejs26"), page), undefined);
});

test("SLES general support is read from the server's own row", () => {
  const rule = {
    purl: "pkg:generic/sles",
    vers: "vers:semver/>=16.1.0|<16.2.0",
    event: "scheduled-end-of-life",
    deadline: "2028-11-30",
    sources: [{ url: "https://www.suse.com/lifecycle/" }],
  } as unknown as Parameters<typeof inspectTable>[0];
  const table = (name: string, date: string) =>
    `<table><tr><th>Releases</th><th>FCS Date</th><th>General Ends</th></tr>` +
    `<tr><td>${name} 16.1</td><td>10 Nov 2026</td><td>${date}</td></tr></table>`;
  const server = "SUSE Linux Enterprise Server";
  assert.equal(
    inspectTable(rule, table(server + " for NVIDIA", "30 Nov 2027") + table(server, "30&nbsp;Nov&nbsp;2028")),
    "agree",
  );
  assert.equal(inspectTable(rule, table(server, "30 Nov 2027")), "disagree");
  // The vendor nests each release table inside a layout table.
  const nested = `<table><tr><td>${table(server, "30 Nov 2028")}</td></tr></table>`;
  assert.equal(inspectTable(rule, nested), "agree");
});
