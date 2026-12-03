import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, relative, resolve } from "node:path";
import { test } from "node:test";
import { buildDataBundle, serializeDataBundle } from "../../src/data-bundle.js";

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
    // Build already runs before tests; skip prepack so parallel test workers do not race on dist/.
    const packStdout = execFileSync(npmCmd, ["pack", "--silent", "--ignore-scripts", "--pack-destination", tempRoot], {
      cwd: repoRoot,
      encoding: "utf8",
    }).trim();
    const tarballName = packStdout.split(/\r?\n/).filter(Boolean).at(-1);
    assert.ok(tarballName, `expected npm pack to print tarball filename, got: "${packStdout}"`);
    const tarballPath = join(tempRoot, tarballName);

    const appDir = join(tempRoot, "app");
    await mkdir(appDir, { recursive: true });
    await writeFile(
      join(appDir, "package.json"),
      JSON.stringify({ name: "ebb-pack-consumer", version: "1.0.0", private: true, type: "module" }, null, 2),
      "utf8",
    );

    execFileSync(npmCmd, ["install", "--prefer-offline", "--no-audit", "--no-fund", tarballPath], {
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

    const installedDistSrc = join(appDir, "node_modules", "@velella", "ebb", "dist", "src");
    // ./mcp is a public export; ./mcp/* is intentionally blocked (null).
    const subpaths = (await collectJsModules(installedDistSrc)).filter(
      (name) => name !== "index" && name !== "mcp" && !name.startsWith("mcp/") && name !== "pick-version",
    );
    assert.ok(subpaths.length >= 40, `expected >= 40 dist/src subpaths in tarball, found ${subpaths.length}`);

    const verifyScript = join(appDir, "verify.mjs");
    const infrastructureCases = JSON.parse(await readFile(join(repoRoot, "cases/infrastructure.json"), "utf8")).cases;
    await writeFile(
      verifyScript,
      `
import assert from "node:assert/strict";

const root = await import("@velella/ebb");
assert.deepEqual(Object.keys(root).sort(), [
  "asOf",
  "check",
  "checkAll",
  "createEbb",
  "preload",
  "recent",
  "replacementFor",
  "replacementsFor",
  "rulesFor",
  "sourcesOf",
  "stale",
  "supportedVersions",
  "toICal",
  "upcoming",
]);
assert.equal(root.check("node", "18.20.4").status, "end-of-life");
assert.ok(root.rulesFor("pkg:npm/request").length > 0);
assert.equal(root.replacementFor("pkg:npm/node-sass", "9.0.0"), "pkg:npm/sass");
assert.equal(root.checkAll([{ purl: "pkg:npm/left-pad", version: "1.3.0" }]).summary.byStatus.deprecated, 1);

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
assert.equal(images.codename("ubuntu", "noble").version, "24.04");

const mcp = await import("@velella/ebb/mcp");
assert.equal(typeof mcp.McpServer, "function");
await assert.rejects(() => import("@velella/ebb/mcp/format"), (err) => err?.code === "ERR_PACKAGE_PATH_NOT_EXPORTED");

const subpaths = JSON.parse(process.env.EBB_SUBPATHS);
for (const subpath of subpaths) {
  const mod = await import(\`@velella/ebb/\${subpath}\`);
  assert.equal(typeof mod, "object", \`expected object module for \${subpath}\`);
  assert.notEqual(mod, null, \`expected non-null module for \${subpath}\`);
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
  } finally {
    await rm(tempRoot, { recursive: true, force: true });
  }
});
