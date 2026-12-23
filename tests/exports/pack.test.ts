import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, relative, resolve } from "node:path";
import { test } from "node:test";
import { buildDataBundle, serializeDataBundle } from "../../src/data-bundle.js";
import { cliGoldens } from "../../tools/testing/refresh-cli-golden.js";
import { packageTarball } from "../package-tarball.js";

const npmCmd = process.platform === "win32" ? "npm.cmd" : "npm";

async function collectJsModules(rootDir: string, currentDir = rootDir): Promise<string[]> {
  const entries = await readdir(currentDir, { withFileTypes: true });
  const modules: string[] = [];
  for (const entry of entries) {
    const fullPath = join(currentDir, entry.name);
    if (entry.isDirectory()) {
      modules.push(...(await collectJsModules(rootDir, fullPath)));
    } else if (entry.isFile() && entry.name.endsWith(".js")) {
      modules.push(relative(rootDir, fullPath).replaceAll("\\", "/").slice(0, -".js".length));
    }
  }
  return modules.sort();
}

test("every exported entry point installs and loads cleanly from a packed tarball", async () => {
  const repoRoot = resolve(".");
  const tempRoot = await mkdtemp(join(tmpdir(), "ebb-pack-test-"));
  try {
    const tarballPath = packageTarball(repoRoot, tempRoot);

    const appDir = join(tempRoot, "app");
    await mkdir(appDir, { recursive: true });
    await writeFile(
      join(appDir, "package.json"),
      JSON.stringify({ name: "ebb-pack-consumer", version: "1.0.0", private: true, type: "module" }, null, 2),
      "utf8",
    );

    execFileSync(npmCmd, ["install", "--offline", "--ignore-scripts", "--no-audit", "--no-fund", tarballPath], {
      cwd: appDir,
      stdio: "pipe",
    });

    const snapshot = await buildDataBundle({
      root: repoRoot,
      createdAt: "2099-01-01T00:00:00Z",
      minimumEbbVersion: "0.1.0",
    });
    await writeFile(join(appDir, "snapshot.json"), serializeDataBundle(snapshot));
    await writeFile(join(appDir, "snapshot.json.sigstore.json"), "{}");

    const installedPkg = join(appDir, "node_modules", "@velella", "ebb");
    const installedDistSrc = join(installedPkg, "dist", "src");
    const { exports } = JSON.parse(await readFile(join(installedPkg, "package.json"), "utf8")) as {
      exports: Record<string, string | Record<string, string> | null>;
    };
    const explicitSubpaths = Object.entries(exports).filter(
      ([name, value]) => name.startsWith("./") && !name.includes("*") && value !== null,
    );
    const registryDir = join(installedPkg, "registry");
    const registryPaths = (await readdir(registryDir)).filter((name) => name.endsWith(".json"));
    registryPaths.push(...(await readdir(join(registryDir, "tables"))).map((name) => `tables/${name}`));
    assert.ok(registryPaths.includes("github-actions-shas.json"), "the tarball ships the GitHub Actions SHA map");
    const privatePrefixes = Object.entries(exports)
      .filter(([name, value]) => name.endsWith("*") && value === null)
      .map(([name]) => name.slice(0, -1));
    const subpaths = (await collectJsModules(installedDistSrc)).filter((name) => {
      const path = `./${name}`;
      // Explicit exports are exercised separately below. The catch-all applies to the remaining public files.
      return !Object.hasOwn(exports, path) && !privatePrefixes.some((prefix) => path.startsWith(prefix));
    });
    assert.ok(subpaths.length >= 40, `expected >= 40 dist/src subpaths in tarball, found ${subpaths.length}`);

    const verifyScript = join(appDir, "verify.mjs");
    const imageVectors = JSON.parse(await readFile(join(repoRoot, "conformance/vectors/image-variants.json"), "utf8"));
    const historyVectors = JSON.parse(
      await readFile(join(repoRoot, "tests/release-lines/history-vectors.json"), "utf8"),
    );
    const releaseVectors = JSON.parse(await readFile(join(repoRoot, "tests/release-metadata/vectors.json"), "utf8"));
    const infrastructureCases = JSON.parse(await readFile(join(repoRoot, "cases/infrastructure.json"), "utf8")).cases;
    await writeFile(
      verifyScript,
      `
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { Socket } from "node:net";
import { createRequire } from "node:module";
import { readFile } from "node:fs/promises";
const offline = () => { throw new Error("packed check attempted to access the network"); };
globalThis.fetch = offline;
Socket.prototype.connect = offline;
const require = createRequire(import.meta.url);
assert.throws(() => require("@velella/ebb"), /ESM-only/);

const { lookupProduct } = await import("@velella/ebb/lookup");
for (const vector of ${JSON.stringify(historyVectors)}) {
  const versions = JSON.parse(execFileSync(process.execPath, [
    "node_modules/@velella/ebb/dist/src/bin.js", "versions", vector.purl, "--as-of", vector.asOf, "--json",
  ], { encoding: "utf8" }));
  assert.equal(versions.versionCommand, vector.versionCommand, vector.name);
  if (vector.lines) {
    const lookup = await lookupProduct(vector.purl);
    assert.deepEqual(lookup.history, versions.history, vector.name);
    assert.equal(lookup.versionCommand, vector.versionCommand, vector.name);
    for (const line of vector.lines) {
      assert.deepEqual(versions.history.lines.find(({ id }) => id === line.id), line, vector.name);
      const lifecycleLine = versions.lines.find(({ id }) => id === line.id);
      if (lifecycleLine) assert.equal(lifecycleLine.latest, line.latest);
    }
  } else assert.equal(versions.history, undefined, vector.name);
}
const versionsText = execFileSync(process.execPath, [
  "node_modules/@velella/ebb/dist/src/bin.js", "versions", "pkg:gem/rails", "--as-of", "2026-12-20",
], { encoding: "utf8" });
assert.ok(versionsText.includes("0.5  0.5.0  0.5.7"));
assert.ok(versionsText.includes("Installed version: rails --version"));

const root = await import("@velella/ebb");
assert.deepEqual(Object.keys(root).sort(), [
  "asOf",
  "check",
  "checkAll",
  "createEbb",
  "decisionDiff",
  "optimizeSupport",
  "preload",
  "recent",
  "replacementFor",
  "replacementsFor",
  "rulesFor",
  "sourcesOf",
  "stale",
  "supportedVersions",
  "timeline",
  "toICal",
  "upcoming",
  "upgradePaths",
]);
assert.equal(root.check("node", "18.20.4").status, "end-of-life");
assert.ok(root.rulesFor("pkg:npm/request").length > 0);
assert.equal(root.replacementFor("pkg:npm/node-sass", "9.0.0"), "pkg:npm/sass");
assert.equal(root.checkAll([{ purl: "pkg:npm/left-pad", version: "1.3.0" }]).summary.byStatus.deprecated, 1);

// Replay the deadline acceptance from issue #1373 using the installed package.
const dated = root.rulesFor("pkg:generic/aws-rds/mariadb")
  .find(({ id }) => id === "database.managed.aws-rds.mariadb.10.6.27.standard");
assert.equal(dated?.deadline, "2026-12-31");
const upcoming = root.upcoming({ within: "30d", asOf: "2026-12-07", ecosystem: "database" });
assert.ok(upcoming.items.some(({ ruleId, deadline }) => ruleId === dated.id && deadline === dated.deadline));
const leftPad = root.rulesFor("pkg:npm/left-pad").find(({ id }) => id === "npm.package.left-pad.deprecated");
assert.equal(leftPad?.deadline, undefined);
assert.equal(leftPad?.noDeadline?.reason, "vendor-gives-no-date");
assert.equal(root.upcoming({ within: "30d", asOf: "2026-12-05", purls: [leftPad.purl] }).count, 0);
// Exercise the shipped timeline commands with the same rules as check().
function timeline(command, purl, asOf, format) {
  return execFileSync(process.execPath, [
    "node_modules/@velella/ebb/dist/src/bin.js", command, "--purl", purl,
    "--as-of", asOf, "--within", "7d", "--format", format, "--no-color"
  ], { encoding: "utf8", env: { ...process.env, EBB_OFFLINE: "1" } });
}
for (const [command, purl, version, id, asOf, date, precision] of [
  ["upcoming", dated.purl, "10.6.27", dated.id, "2026-12-30", dated.deadline, "day"],
  ["upcoming", "pkg:generic/java", "27.0.0", "java.jdk.scheduled-end-of-support-27", "2027-03-30", "2027-03-31", "month"],
  ["recent", "pkg:generic/google-cloud-functions-runtime/nodejs8", "1.0.0", "serverless.google-cloud-functions.nodejs8", "2021-03-01", "2021-02-28", "month"],
  ["upcoming", leftPad.purl, "1.3.0", leftPad.id, "2026-12-05", null, undefined],
]) {
  const match = root.check(purl, version).matches.find(m => m.ruleId === id);
  assert.ok(match, id);
  assert.equal(match.date, date, id);
  const items = JSON.parse(timeline(command, purl, asOf, "json")).items;
  if (date === null) {
    assert.equal(match.datePrecision, undefined);
    assert.deepEqual(items, []);
    continue;
  }
  const item = items.find(row => row.ruleId === id);
  assert.equal(item.deadline, match.date, id);
  assert.equal(match.datePrecision ?? "day", precision, id);
  assert.equal(item.datePrecision ?? "day", precision, id);
  for (const format of ["text", "markdown"]) {
    const output = timeline(command, purl, asOf, format);
    assert.ok(output.includes(precision === "month" ? date.slice(0, 7) : date), output);
    if (precision === "month") assert.ok(!output.includes(date), output);
  }
}
const deadlineOutput = execFileSync(
  process.execPath,
  ["node_modules/@velella/ebb/dist/src/bin.js", "check", "pkg:npm/left-pad@1.3.0", "--fail-on", "never"],
  { encoding: "utf8", env: { ...process.env, EBB_OFFLINE: "1", EBB_DATA_DIR: "deadline-test-data" } },
);
assert.ok(deadlineOutput.includes("Deadline: no date announced by the vendor"));

const alpineCoreutils = root.check("pkg:apk/alpine/coreutils", "9.7-r1", "2026-12-14");
assert.equal(alpineCoreutils.status, "scheduled");
assert.equal(alpineCoreutils.matches[0]?.date, "2027-05-01");
assert.equal(alpineCoreutils.matches[0]?.sources[0]?.url, "https://alpinelinux.org/releases.json");
assert.equal(root.check("pkg:apk/alpine/coreutils", "0.0.0-r0", "2026-12-14").matches.length, 0);

const debianTar = root.check("pkg:deb/debian/tar", "1.34+dfsg-1.2+deb12u1", "2026-12-14");
assert.equal(debianTar.status, "scheduled");
assert.equal(debianTar.matches[0]?.date, "2028-06-30");
assert.equal(debianTar.matches[0]?.sources[0]?.url,
  "https://salsa.debian.org/debian/distro-info-data/-/raw/main/debian.csv");
assert.equal(root.check("pkg:deb/debian/tar", "0.0.0-0", "2026-12-14").matches.length, 0);

const rhelTar = root.check("pkg:rpm/redhat/tar", "1.34-6.el9_1", "2026-12-14");
assert.equal(rhelTar.status, "scheduled");
assert.equal(rhelTar.matches[0]?.date, "2032-05-31");
assert.equal(rhelTar.matches[0]?.sources[0]?.url,
  "https://access.redhat.com/product-life-cycles/api/v1/products?name=Red%20Hat%20Enterprise%20Linux");
assert.equal(root.check("pkg:rpm/redhat/tar", "0.0.0-0", "2026-12-14").matches.length, 0);

const ubuntuTar = root.check("pkg:deb/ubuntu/tar", "1.35+dfsg-3ubuntu0.5", "2026-12-14");
assert.equal(ubuntuTar.status, "scheduled");
assert.equal(ubuntuTar.matches[0]?.date, "2029-05-31");
assert.equal(ubuntuTar.matches[0]?.sources[0]?.url,
  "https://salsa.debian.org/debian/distro-info-data/-/raw/main/ubuntu.csv");
assert.equal(root.check("pkg:deb/ubuntu/tar", "0.0.0-0", "2026-12-14").matches.length, 0);

// Replay the declarations from issue #626 using the installed resolver and bundled rules.
const { buildForecast } = await import("@velella/ebb/forecast");
const pins = [
  ["cog", "pkg:github/actions/upload-artifact", "6.0.0", "github-actions.upload-artifact.retired", null],
  ["lwan-upload", "pkg:github/actions/upload-artifact", "3.0.0", "github-actions.upload-artifact.retired", "2025-01-30"],
  ["Youtube-Downloader-Bot", "pkg:generic/python", "3.8.7", "python.runtime.eol-3.9-and-older", "2024-10-07"],
  ["sourcecred", "pkg:docker/library/node", "12.0.0", "container.node.eol-21-and-older", "2022-04-30"],
  ["hexagonal_ddd", "pkg:docker/library/mysql", "5.6.36", "container.mysql.eol-8.0-and-older", "2021-02-01"],
  ["lazygit", "pkg:docker/library/alpine", "3.19.0", "container.alpine.eol-3.20-and-older", "2025-11-01"],
  ["lwan-alpine", "pkg:docker/library/alpine", "3.14.0", "container.alpine.eol-3.20-and-older", "2023-05-01"],
  ["kube-cleanup-operator", "pkg:docker/library/golang", "1.21.6", "container.golang.eol-1.25-and-older", "2024-08-13"],
];
const forecastRules = new Map();
const findings = [];
for (const [id, purl, version, ruleId, date] of pins) {
  const result = root.check(purl, version);
  if (date === null) {
    assert.equal(result.status, "ok", id);
    continue;
  }
  const match = result.matches.find((entry) => entry.ruleId === ruleId);
  assert.equal(match?.date, date, id);
  const rule = root.rulesFor(purl).find((entry) => entry.id === ruleId);
  assert.ok(rule, ruleId);
  forecastRules.set(ruleId, rule);
  const { ecosystem, title, summary, severity, sources } = rule;
  findings.push({ id, ruleId, version, detector: ecosystem, title, summary, severity, sources, location: { path: id } });
}
const forecast = buildForecast({ root: ".", findings }, [...forecastRules.values()], "2025-03-01", 36);
const affectedPins = forecast.groups.flatMap(({ events }) =>
  events.flatMap(({ date, findings }) => findings.map(({ id }) => [id, date])),
);
assert.deepEqual(affectedPins, [["lazygit", "2025-11-01"]]);

const browser = await import("@velella/ebb/browser");
const scopedCheck = root.createEbb({ ecosystems: ["npm", "github-actions"] }).check;
for (const evaluate of [root.check, browser.check, scopedCheck]) {
  const checkout = "pkg:github/actions/checkout";
  assert.deepEqual(evaluate(checkout + "@4.0.0"), evaluate(checkout, "4.0.0"));
  assert.equal(evaluate(checkout + "@4.0.0", "5.0.0").status, "ok");
  assert.equal(evaluate("pkg:npm/request").status, "deprecated");
  assert.equal(evaluate(checkout).status, "version-dependent");
  assert.equal(evaluate("pkg:npm/ebb-versionless-test-unknown").status, "no-data");
}
for (const { purl, version, rules } of ${JSON.stringify(infrastructureCases)}) {
  for (const api of [root, browser]) {
    assert.deepEqual(api.check(purl, version).matches.map(({ ruleId }) => ruleId).sort(), rules.toSorted());
  }
}
const browserCalendar = browser.toICal({ ecosystem: "nodejs", asOf: "2026-11-12", within: "1y" });
assert.ok(browserCalendar.includes("UID:nodejs.runtime.eol-22@velella.sh"));
assert.equal(typeof browser.supportedVersions, "function");
const browserNode = browser.supportedVersions("node", { asOf: "2026-11-15" });
assert.equal(browserNode.recommendation && browserNode.recommendation.lineId, "26.x");
const browserPython = browser.supportedVersions("python", { asOf: "2026-11-15" });
assert.equal(browserPython.recommendation && browserPython.recommendation.lineId, "3.15");
await assert.rejects(() => import("@velella/ebb/pick-version"), (err) => err && err.code === "ERR_PACKAGE_PATH_NOT_EXPORTED");

const pkg = await import("@velella/ebb/package.json", { with: { type: "json" } });
assert.equal(pkg.default.name, "@velella/ebb");

const compat = await import("@velella/ebb/compat");
assert.equal(compat.firstSupporting("pkg:pypi/django", "pkg:generic/python", "3.13").version, "2.0a1");
assert.equal(compat.supports("pkg:npm/next", "12.0.0", "pkg:generic/nodejs", "16.20.0").row.kind, "declared");

const { updateData } = await import("@velella/ebb/data-update");
const update = await updateData({
  from: "snapshot.json",
  cacheDirectory: "snapshot-cache",
  verifySignature: () => ({ identity: "packed-test", issuer: "packed-test" }),
});
assert.equal(update.status, "updated");
assert.ok(update.rules.npm.after > 0);
assert.ok(!Object.hasOwn(update.rules, "github-actions-shas"));

const images = await import("@velella/ebb/image-variants");
assert.equal(images.baseImageOf("pkg:docker/library/node", "22").purl, "pkg:generic/debian");
const nextBase = images.nextCodename("debian", "bookworm");
assert.equal(nextBase.status, "known");
assert.deepEqual([nextBase.codename, nextBase.version, nextBase.releasedAt], ["trixie", "13", "2025-08-09"]);
assert.match(nextBase.source.url, /^https:\\/\\/www\\.debian\\.org\\//);
assert.match(nextBase.source.accessedAt, /^\\d{4}-\\d{2}-\\d{2}$/);
assert.deepEqual(images.nextCodename("debian", "missing"), { status: "unknown" });
for (const { family, name, version } of ${JSON.stringify(imageVectors.codenames)}) {
  assert.equal(images.codename(family, name)?.version ?? null, version, name);
}

const releases = await import("@velella/ebb/release-metadata");
for (const { purl, version, asOf, expected } of ${JSON.stringify(releaseVectors.cases)}) {
  const actual = releases.releaseMetadata(purl, version, { asOf });
  if (!expected) {
    assert.deepEqual(actual, { status: "unknown" }, purl + version);
    continue;
  }
  assert.equal(actual.status, "known");
  assert.deepEqual([actual.releasedAt, actual.ageDays, "usage" in actual], [expected.releasedAt, expected.ageDays, expected.usage]);
  assert.match(actual.source.url, /^https:\\/\\/(registry\\.npmjs\\.org|pypi\\.org)\\//);
  assert.match(actual.source.accessedAt, /^\\d{4}-\\d{2}-\\d{2}$/);
}
const releaseTable = await readFile("node_modules/@velella/ebb/registry/tables/release-metadata.json");
assert.ok(releaseTable.length < 262144, "release metadata table must stay within its 256 KiB budget");

const mcp = await import("@velella/ebb/mcp");
assert.equal(typeof mcp.McpServer, "function");
await assert.rejects(() => import("@velella/ebb/mcp/format"), (err) => err?.code === "ERR_PACKAGE_PATH_NOT_EXPORTED");
await assert.rejects(() => import("@velella/ebb/cli/commands/as-of"), (err) => err?.code === "ERR_PACKAGE_PATH_NOT_EXPORTED");
await assert.rejects(() => import("@velella/ebb/data-update/download"), (err) => err?.code === "ERR_PACKAGE_PATH_NOT_EXPORTED");

const dataRoot = new URL("./node_modules/@velella/ebb/", import.meta.url);
const { decodeRegistry } = await import(new URL("dist/src/packed/compact-registry.js", dataRoot).href);
for (const path of ${JSON.stringify(registryPaths)}) {
  const jsonFile = new URL(\`registry/\${path}\`, dataRoot);
  const registry = JSON.parse(await readFile(jsonFile, "utf8"));
  const imported = await import(\`@velella/ebb/registry/\${path}\`, { with: { type: "json" } });
  assert.deepEqual(imported.default, registry, path);
  // The tarball stores ecosystem registries in the compact form; the data modules return the decoded full form.
  if (registry.schemaVersion === "ebb.registry.v2" || registry.encoding === "ebb.registry.compact.v1") {
    const full = decodeRegistry(registry);
    const name = full.ecosystem;
    const module = await import(\`@velella/ebb/data/ecosystems/\${name}\`);
    assert.deepEqual(structuredClone(module.rules), full.rules, name);
    assert.deepEqual(structuredClone(module.data), full, name);
    if (registry.rules.length > 0) assert.notEqual(module.rules[0], imported.default.rules[0], name);
  }
}
for (const [path, target] of ${JSON.stringify(explicitSubpaths)}) {
  const options = typeof target === "string" && target.endsWith(".json") ? { with: { type: "json" } } : undefined;
  assert.equal(typeof await import(\`@velella/ebb/\${path.slice(2)}\`, options), "object", path);
}
const subpaths = JSON.parse(process.env.EBB_SUBPATHS);
for (const subpath of subpaths) {
  const mod = await import(\`@velella/ebb/\${subpath}\`);
  assert.equal(typeof mod, "object", \`expected object module for \${subpath}\`);
  assert.notEqual(mod, null, \`expected non-null module for \${subpath}\`);
  if (subpath.startsWith("data/ecosystems/")) {
    const alias = subpath.replace("data/ecosystems/", "data/");
    assert.equal(await import(\`@velella/ebb/\${alias}\`), mod, alias);
  }
}
console.log(JSON.stringify({ verifiedSubpaths: subpaths.length }));
`,
      "utf8",
    );

    const verifyStdout = execFileSync(process.execPath, [verifyScript], {
      cwd: appDir,
      encoding: "utf8",
      env: { ...process.env, EBB_DATA_DIR: join(tempRoot, "data"), EBB_SUBPATHS: JSON.stringify(subpaths) },
    });
    const parsed = JSON.parse(verifyStdout) as { verifiedSubpaths: number };
    assert.equal(parsed.verifiedSubpaths, subpaths.length);
    cliGoldens(join(installedDistSrc, "bin.js"));
  } finally {
    await rm(tempRoot, { recursive: true, force: true });
  }
});
