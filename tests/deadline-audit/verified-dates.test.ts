import assert from "node:assert/strict";
import { test } from "node:test";

import { check, rulesFor, upcoming } from "../../src/index.js";
import { versContains } from "../../src/vers.js";
import { hasArchiveReference } from "../../tools/sources/archive-reference.js";

// Each symbol boundary comes from the Node.js deprecation history and release index.
const nodeDates = [
  ["fs.exists", "1.0.0", "2015-01-14"],
  ["buffer.constructor", "10.0.0", "2018-04-24"],
  ["util.isarray", "4.0.0", "2015-09-08"],
  ["util.extend", "6.0.0", "2016-04-26"],
  ["util.isstring", "23.0.0", "2024-10-16"],
  ["crypto.createcipher", "22.0.0", "2024-04-24"],
  ["process.binding", "10.9.0", "2018-08-15"],
  ["fs.rmdir-recursive", "25.0.0", "2025-10-15"],
  ["tls.createsecurepair", "24.0.0", "2025-05-06"],
  ["util.isboolean", "23.0.0", "2024-10-16"],
  ["util.isbuffer", "23.0.0", "2024-10-16"],
  ["util.isdate", "23.0.0", "2024-10-16"],
  ["util.iserror", "23.0.0", "2024-10-16"],
  ["util.isfunction", "23.0.0", "2024-10-16"],
  ["util.isnull", "23.0.0", "2024-10-16"],
  ["util.isnullorundefined", "23.0.0", "2024-10-16"],
  ["util.isnumber", "23.0.0", "2024-10-16"],
  ["util.isobject", "23.0.0", "2024-10-16"],
  ["util.isprimitive", "23.0.0", "2024-10-16"],
  ["util.isregexp", "23.0.0", "2024-10-16"],
  ["util.issymbol", "23.0.0", "2024-10-16"],
  ["util.isundefined", "23.0.0", "2024-10-16"],
  ["util.log", "23.0.0", "2024-10-16"],
  ["util.print", "12.0.0", "2019-04-23"],
  ["util.puts", "12.0.0", "2019-04-23"],
  ["util.debug", "12.0.0", "2019-04-23"],
  ["util.error", "12.0.0", "2019-04-23"],
  ["slowbuffer", "25.0.0", "2025-10-15"],
  ["os.tmpdir", "14.0.0", "2020-04-21"],
  ["os.getnetworkinterfaces", "12.0.0", "2019-04-23"],
  ["crypto.createcredentials", "11.0.0", "2018-10-23"],
  ["crypto.credentials", "11.0.0", "2018-10-23"],
  ["crypto.prng", "11.0.0", "2018-10-23"],
  ["crypto.fips", "10.0.0", "2018-04-24"],
  ["crypto.default-encoding", "20.0.0", "2023-04-17"],
  ["process.assert", "23.0.0", "2024-10-16"],
  ["module.createrequirefrompath", "16.0.0", "2021-04-20"],
  ["process.mainmodule", "14.0.0", "2020-04-21"],
  ["module.parent", "14.6.0", "2020-07-20"],
  ["process.getactive", "17.6.0", "2022-02-22"],
  ["process.tickcallback", "12.12.0", "2019-10-11"],
  ["util.tousvstring", "20.8.0", "2023-09-28"],
  ["util.types.isnativeerror", "24.2.0", "2025-06-09"],
  ["fs.access-constants", "25.0.0", "2025-10-15"],
  ["timers.enroll", "24.0.0", "2025-05-06"],
  ["timers.unenroll", "24.0.0", "2025-05-06"],
  ["timers.active", "24.0.0", "2025-05-06"],
  ["timers.unrefactive", "24.0.0", "2025-05-06"],
  ["child-process.customfds", "12.0.0", "2019-04-23"],
  ["vm.script.producecacheddata", "10.6.0", "2018-07-04"],
  ["crypto.rsa-pss-options", "25.0.0", "2025-10-15"],
  ["crypto.hash", "22.0.0", "2024-04-24"],
  ["crypto.hmac", "22.0.0", "2024-04-24"],
  ["fs.stats", "22.0.0", "2024-04-24"],
  ["crypto.certificate", "14.9.0", "2020-08-27"],
  ["assert.calltracker", "25.0.0", "2025-10-15"],
  ["module.register", "25.9.0", "2026-03-31"],
  ["path.makelong", "9.0.0", "2017-10-31"],
  ["async-hooks.currentid", "9.0.0", "2017-10-31"],
  ["async-hooks.triggerid", "9.0.0", "2017-10-31"],
  ["tls.convertnpnprotocols", "11.0.0", "2018-10-23"],
  ["tls.parsecertstring", "18.0.0", "2022-04-18"],
  ["tls.cryptostream", "10.0.0", "2018-04-24"],
  ["tls.securepair", "24.0.0", "2025-05-06"],
  ["net.setsimultaneousaccepts", "24.0.0", "2025-05-06"],
  ["intl.v8breakiterator", "9.0.0", "2017-10-31"],
  ["vm.runindebugcontext", "10.0.0", "2018-04-24"],
  ["fs.lchmod", "0.4.7", "2011-08-26"],
  ["require.extensions", "0.10.6", "2013-05-14"],
  ["repl.builtinmodules", "24.0.0", "2025-05-06"],
  ["repl.builtinlibs", "14.3.0", "2020-05-19"],
  ["url.parse", "18.13.0", "2022-10-17"],
] as const;

test("publishes the verified event dates at their exact Node.js symbol version boundaries", () => {
  const rules = new Map(rulesFor("pkg:generic/nodejs").map((rule) => [rule.id, rule]));
  for (const [symbol, version, date] of nodeDates) {
    const id = `nodejs.symbol.${symbol}`;
    const rule = rules.get(id);
    assert.ok(rule, id);
    assert.equal(rule.deadline, date, id);
    assert.ok(versContains(rule.vers, version), id);
    assert.equal(versContains(rule.vers, `${version}-0`), false, id);
    const index =
      symbol === "fs.exists" ? "https://iojs.org/dist/index.json" : "https://nodejs.org/download/release/index.json";
    for (const url of ["https://nodejs.org/api/deprecations.html", index]) {
      const source = rule.sources.find((source) => source.url === url);
      assert.ok(hasArchiveReference(source?.archiveUrl, source?.archivedAt), id);
    }
  }
});

test("the legacy Node.js group date tracks the last ended release line", () => {
  const legacy = rulesFor("pkg:generic/nodejs").find(({ id }) => id === "nodejs.runtime.legacy");
  assert.equal(legacy?.deadline, "2023-09-11");
  assert.equal(versContains(legacy.vers, "17.9.1"), true);
  assert.equal(versContains(legacy.vers, "18.0.0"), false);
  const schedule = legacy.sources.find(
    ({ url }) => url === "https://raw.githubusercontent.com/nodejs/Release/main/schedule.json",
  );
  assert.ok(hasArchiveReference(schedule?.archiveUrl, schedule?.archivedAt));
});

const pythonSymbols = [
  "asyncio.get-event-loop",
  "shutil.rmtree-onerror",
  "importlib.util.set-package",
  "importlib.util.set-loader",
  "importlib.util.module-for-loader",
  "ssl.wrap-socket",
  "ssl.match-hostname",
  "ssl.rand-pseudo-bytes",
  "io.openwrapper",
  "configparser.safeconfigparser",
] as const;

test("publishes the verified Python 3.12 dates and source history", () => {
  const rules = new Map(rulesFor("pkg:generic/python").map((rule) => [rule.id, rule]));
  for (const symbol of pythonSymbols) {
    const id = `python.symbol.${symbol}`;
    const rule = rules.get(id);
    assert.ok(rule, id);
    assert.equal(rule.deadline, "2023-10-02", id);
    assert.ok(versContains(rule.vers, "3.12.0"), id);
    assert.equal(versContains(rule.vers, "3.11.9"), false, id);
    for (const url of ["https://docs.python.org/3.12/whatsnew/3.12.html", "https://peps.python.org/pep-0693/"]) {
      const source = rule.sources.find((source) => source.url === url);
      assert.ok(hasArchiveReference(source?.archiveUrl, source?.archivedAt), id);
    }
  }
});

test("dates Python standard library changes from the final release, including removals", () => {
  const rules = new Map(rulesFor("pkg:generic/python").map((rule) => [rule.id, rule]));
  const releases = [
    ["symbol.ast.constant-nodes", "deprecated", "3.8", "2019-10-14", "0569"],
    ["symbol.typing.bytestring", "deprecated", "3.9", "2020-10-05", "0596"],
    ["symbol.locale.getdefaultlocale", "deprecated", "3.11", "2022-10-24", "0664"],
    ["symbol.pty.master-open", "deprecated", "3.12", "2023-10-02", "0693"],
    ["module.distutils.removed", "removed", "3.12", "2023-10-02", "0693"],
    ["module.msilib.removed", "removed", "3.13", "2024-10-07", "0719"],
    ["symbol.sysconfig.expand-makefile-vars", "deprecated", "3.14", "2025-10-07", "0745"],
  ] as const;
  for (const [symbol, event, version, date, pep] of releases) {
    const id = `python.${symbol}`;
    const rule = rules.get(id);
    assert.ok(rule, id);
    assert.equal(rule.event, event, id);
    assert.equal(rule.deadline, date, id);
    assert.ok(versContains(rule.vers, `${version}.0`), id);
    assert.equal(versContains(rule.vers, `${version}.0rc1`), false, id);
    const schedule = rule.sources.find(({ url }) => url === `https://peps.python.org/pep-${pep}/`);
    assert.ok(hasArchiveReference(schedule?.archiveUrl, schedule?.archivedAt), id);
    assert.ok(
      rule.sources.some(({ archiveUrl }) => archiveUrl?.includes("/python/cpython/")),
      id,
    );
  }
});

test("keeps the dated Terraform event in its window and npm absence out of upcoming", () => {
  const date = "2019-11-13";
  const rule = rulesFor("pkg:generic/terraform").find(({ id }) => id === "terraform.syntax.interpolation-only");
  assert.equal(rule?.deadline, date);
  assert.ok(
    upcoming({ within: "7d", asOf: "2019-11-12", ecosystem: "terraform" }).items.some(
      (item) => item.ruleId === rule.id && item.deadline === date,
    ),
  );
  const npm = rulesFor("pkg:npm/left-pad").find(({ id }) => id === "npm.package.left-pad.deprecated");
  assert.equal(npm?.deadline, undefined);
  assert.equal(npm?.noDeadline?.reason, "vendor-gives-no-date");
  assert.equal(upcoming({ within: "30d", asOf: "2026-12-05", purls: ["pkg:npm/left-pad"] }).count, 0);
});

test("preserves release dates for Go and .NET and undated npm stub notices", () => {
  const examples = [
    ["pkg:generic/golang", "go.api.io-ioutil.deprecated", "2021-02-16"],
    ["pkg:generic/golang", "go.godebug.asynctimerchan.removed", "2026-08-19"],
    ["pkg:generic/dotnet", "dotnet.api.binaryformatter.deprecated", "2020-11-10"],
    ["pkg:generic/dotnet", "dotnet.api.binaryformatter.removed", "2024-11-12"],
  ] as const;
  for (const [purl, id, date] of examples) {
    const rule = rulesFor(purl).find((candidate) => candidate.id === id);
    assert.equal(rule?.deadline, date, id);
    assert.ok(
      rule.sources.every(({ archiveUrl, archivedAt }) => hasArchiveReference(archiveUrl, archivedAt)),
      id,
    );
  }
  const stubPurl = "pkg:npm/%40types/diff";
  const stub = rulesFor(stubPurl).find(({ id }) => id === "npm.package.types.diff.deprecated");
  assert.equal(stub?.deadline, undefined);
  assert.equal(stub?.noDeadline?.reason, "vendor-gives-no-date");
  assert.equal(stub?.noDeadline?.source, "https://registry.npmjs.org/@types%2fdiff");
  assert.equal(check(stubPurl, "8.0.0").status, "deprecated");
  assert.equal(check(stubPurl, "7.0.2").status, "ok");
});

test("returns exact product support dates and archived undated npm notices", () => {
  const dated = [
    ["pkg:npm/react-native", "npm.package.react-native.0.77-to-0.84.end-of-support", "2026-08-11"],

    ["pkg:pypi/sklearn", "python.package.sklearn.deprecated", "2022-11-07"],
    ["pkg:pypi/poetry-version-plugin", "python.package.poetry-version-plugin.deprecated", "2024-09-08"],
    ["pkg:pypi/vsdeband", "python.package.vsdeband.deprecated", "2025-02-13"],
    ["pkg:pypi/vsscale", "python.package.vsscale.deprecated", "2025-02-13"],
    ["pkg:pypi/multimodal-timesfm", "python.package.multimodal-timesfm.deprecated", "2026-03-18"],
    ["pkg:pypi/opennms-api-wrapper", "python.package.opennms-api-wrapper.deprecated", "2026-08-19"],
    ["pkg:pypi/pyinj", "python.package.pyinj.archived", "2025-09-15"],

    ["pkg:npm/%40angular/core", "npm.package.angular.core.v18-and-older.end-of-support", "2025-11-21"],
    ["pkg:npm/%40angular/core", "npm.package.angular.core.v19.end-of-support", "2026-05-19"],
    ["pkg:npm/node-sass", "npm.package.node-sass.deprecated", "2024-07-24"],
    ["pkg:npm/react-beautiful-dnd", "npm.package.react-beautiful-dnd.deprecated", "2024-10-14"],
    ["pkg:generic/github-actions/set-output", "github-actions.workflow-command.set-output", "2022-10-11"],
    ["pkg:generic/github-actions/save-state", "github-actions.workflow-command.save-state", "2022-10-11"],
    ["pkg:generic/aws-rds/postgres", "database.aws-rds-postgres.end-of-support-10", "2023-04-17"],
    ["pkg:generic/java", "java.api.nashorn.removed", "2020-09-15"],
    ["pkg:maven/org.springframework.boot/spring-boot", "java.maven.spring-boot.legacy-2x.end-of-support", "2023-06-30"],
  ] as const;
  for (const [purl, id, date] of dated) {
    assert.equal(rulesFor(purl).find((rule) => rule.id === id)?.deadline, date, id);
  }
  const undated = rulesFor("pkg:npm/npmlog").find((rule) => rule.id === "npm.package.npmlog.eol");
  assert.equal(undated?.deadline, undefined);
  assert.equal(undated?.noDeadline?.reason, "vendor-gives-no-date");
  const source = undated?.sources.find(({ url }) => url === undated.noDeadline?.source);
  assert.ok(hasArchiveReference(source?.archiveUrl, source?.archivedAt));
  assert.equal(check("pkg:npm/npmlog", "7.0.1").status, "end-of-life");
  assert.equal(check("pkg:npm/express", "4.21.0").status, "ok");
});

test("uses publisher-dated package and tool events and per-release Java cutoffs", () => {
  const dated = [
    ["pkg:npm/protractor", "npm.package.protractor.deprecated", "2022-08-10"],
    ["pkg:npm/eslint", "npm.package.eslint-9.deprecated", "2026-08-06"],
    ["pkg:pypi/agentops-toolkit", "python.package.agentops-toolkit.eol", "2026-05-29"],
    ["pkg:pypi/distribute", "python.package.distribute.deprecated", "2013-07-05"],
    ["pkg:pypi/asyncio-requests", "python.package.asyncio-requests.deprecated", "2026-08-19"],
    [
      "pkg:golang/go.opentelemetry.io/otel/exporters/zipkin",
      "go.module.go.opentelemetry.io.otel.exporters.zipkin.deprecated",
      "2026-02-02",
    ],
    ["pkg:generic/dockerfile", "container.dockerfile.legacy-env-format", "2020-12-08"],
    ["pkg:maven/mysql/mysql-connector-java", "java.maven.mysql.mysql-connector-java.relocated", "2022-10-11"],
  ] as const;
  for (const [purl, id, date] of dated) {
    assert.equal(rulesFor(purl).find(({ id: candidate }) => candidate === id)?.deadline, date, id);
  }
  const javaCases = [
    ["9.0.0", "2018-03-20"],
    ["10.0.0", "2018-09-25"],
  ] as const;
  for (const [version, date] of javaCases) {
    const checked = check("pkg:generic/java", version);
    assert.equal(checked.matches.find(({ ruleId }) => ruleId === "java.jdk.end-of-support-9-10")?.date, date);
  }
  const notices = [
    ["pkg:npm/gulp-util", "https://registry.npmjs.org/gulp-util/latest"],
    ["pkg:pub/analysis_server_client", "https://pub.dev/api/packages/analysis_server_client"],
  ] as const;
  for (const [purl, source] of notices) {
    const rule = rulesFor(purl).find((candidate) => candidate.noDeadline?.source === source);
    assert.equal(rule?.deadline, undefined, purl);
    assert.equal(rule?.noDeadline?.reason, "vendor-gives-no-date", purl);
  }
});

test("Cloud Run functions preserve the decommission month separately from deprecation", () => {
  for (const [runtime, date] of [
    ["nodejs6", "2020-08-31"],
    ["nodejs8", "2021-02-28"],
    ["go111", "2021-02-28"],
  ] as const) {
    const purl = "pkg:generic/google-cloud-functions-runtime/" + runtime;
    const id = "serverless.google-cloud-functions." + runtime;
    const match = check(purl, "1.0.0").matches.find((m) => m.ruleId === id);
    assert.equal(match?.date, date);
    assert.equal(match.datePrecision, "month");
    assert.equal(rulesFor(purl).find((r) => r.id === id)?.noDeadline, undefined);
    assert.ok(!check(purl + "9", "1.0.0").matches.some((m) => m.ruleId === id));
  }
});
