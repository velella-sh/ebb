/** Post-release acceptance: run the 0.3.4 scenarios against the exact package published on npm. */
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { open } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { chromium } from "playwright";
import { summarize } from "../tree-accuracy/compare.js";
import { compareRoot } from "../tree-accuracy/harness.js";

const [prefix, out] = process.argv.slice(2);
if (!prefix || !out) throw new Error("Usage: accept-published.js <npm ci prefix> <directory>");

// The prefix is installed from a lockfile, so npm has already verified the package against this integrity.
const lock = JSON.parse(readFileSync(join(prefix, "package-lock.json"), "utf8")) as {
  packages: Record<string, { version: string; integrity: string }>;
};
const { version, integrity } = lock.packages["node_modules/@velella/ebb"]!;
const entry = resolve(prefix, "node_modules/@velella/ebb/dist/src/index.js");
const temporary = () => mkdtempSync(join(tmpdir(), "ebb-accept-"));

interface Scenario {
  dataVersion: string | null;
  graphSize: Record<string, number>;
  failures: string[];
  [key: string]: unknown;
}

// A fixed past day, so a rerun compares the same registry state.
const AS_OF = "2026-12-01";
const RELEASES = "https://github.com/velella-sh/ebb/releases/download";
const IDENTITY =
  "^https://github\\.com/velella-sh/ebb/\\.github/workflows/data-release\\.yml@refs/(?:tags/data-v\\d{4}\\.\\d{2}\\.\\d{2}(?:\\.\\d+)?|heads/main)$";

async function download(url: string, file: string) {
  const response = await fetch(url, { signal: AbortSignal.timeout(600_000) });
  if (!response.ok) throw new Error(`${url} returned HTTP ${response.status}`);
  writeFileSync(file, Buffer.from(await response.arrayBuffer()));
}

// accept-graph: the published resolver on the signed history graph, against a real `npm install` of the same day.
async function graph(): Promise<Scenario> {
  const directory = temporary();
  const latest = join(directory, "latest.json");
  await download(`${RELEASES}/data-latest/ebb-data-latest.json`, latest);
  const dataVersion = (JSON.parse(readFileSync(latest, "utf8")) as { manifest: { version: string } }).manifest.version;
  const url = `${RELEASES}/data-v${dataVersion}/ebb-dependency-history-${dataVersion}.idx`;
  const file = join(directory, "history.idx");
  await download(url, file);
  await download(`${url}.sigstore.json`, `${file}.sigstore.json`);
  execFileSync(
    "cosign",
    ["verify-blob", "--bundle", `${file}.sigstore.json`, "--certificate-identity-regexp", IDENTITY].concat([
      "--certificate-oidc-issuer",
      "https://token.actions.githubusercontent.com",
      file,
    ]),
    { stdio: "inherit" },
  );
  const published = (await import(pathToFileURL(entry).href)) as typeof import("../../src/index.js");
  const handle = await open(file, "r");
  const failures: string[] = [];
  try {
    const history = await published.openDependencyGraph({
      size: statSync(file).size,
      async read(offset, length) {
        const bytes = new Uint8Array(length);
        const { bytesRead } = await handle.read(bytes, 0, length, offset);
        return bytes.subarray(0, bytesRead);
      },
    });
    const root = await compareRoot("npm", "jest", AS_OF, history, published.resolveTreeAtDate);
    if (!root.real || root.error) failures.push(`install: ${root.error ?? "no result"}`);
    if (!root.ours.length) failures.push("resolved tree is empty");
    const real = [...new Set(root.real ?? [])];
    const difference = summarize({
      measuredAt: new Date().toISOString(),
      commit: null,
      asOf: AS_OF,
      environment: {},
      roots: [root],
    }).ecosystems.npm;
    return {
      dataVersion,
      graphSize: { bytes: statSync(file).size, resolvedReleases: root.ours.length, installedReleases: real.length },
      graph: url,
      package: "jest",
      asOf: AS_OF,
      environment: { node: process.version, npm: execFileSync("npm", ["--version"], { encoding: "utf8" }).trim() },
      difference,
      onlyInstalled: real.filter((name) => !root.ours.includes(name)).sort(),
      onlyResolved: root.ours.filter((name) => !real.includes(name)).sort(),
      issues: root.issues,
      failures,
    };
  } finally {
    await handle.close();
  }
}

// accept-xray: the public page draws the tree for a typed name, states the old share and date, and sends no name.
async function xray(): Promise<Scenario> {
  const page = "https://velella.sh/ebb/xray/";
  const name = "react-scripts";
  const failures: string[] = [];
  const sent: string[] = [];
  let bytes = 0;
  const browser = await chromium.launch();
  try {
    const tab = await browser.newPage();
    tab.on("request", (request) => sent.push(`${request.url()} ${request.postData() ?? ""}`));
    tab.on("response", async (response) => {
      if (/\/xray[^/]*\.bin$/u.test(response.url())) bytes = (await response.body()).length;
    });
    await tab.goto(page, { waitUntil: "networkidle" });
    await tab.locator("[data-tool-paste-input]").fill(name);
    await tab.getByRole("button", { name: "Run", exact: true }).click();
    const answer = tab.getByText(/react-scripts \S+: \d+ dependencies, \d+% on old lines/u).first();
    await answer.waitFor();
    const status = await answer.innerText();
    const [, dependencies, share, date] =
      /(\d+) dependencies, (\d+)% on old lines .* in npm data of (\d{4}-\d\d-\d\d)/u.exec(status) ?? [];
    if (!date) failures.push(`no data date in: ${status}`);
    await tab.locator(".tool-island-tree ul summary").first().click();
    await tab.locator(".tool-island-tree ul ul li").first().waitFor();
    // The analytics beacon reports on page hide; give it that chance before closing.
    await tab.goto("about:blank", { waitUntil: "networkidle" });
    for (const request of sent) {
      if (decodeURIComponent(request).includes(name)) failures.push(`request names ${name}: ${request.slice(0, 200)}`);
    }
    return {
      dataVersion: date ?? null,
      graphSize: { bytes, dependencies: Number(dependencies) },
      page,
      package: name,
      oldSharePercent: Number(share),
      status,
      requests: sent.length,
      failures,
    };
  } finally {
    await browser.close();
  }
}

const { GITHUB_SERVER_URL: server, GITHUB_REPOSITORY: repository, GITHUB_RUN_ID: id } = process.env;
const tag = execFileSync("git", ["ls-remote", "origin", `refs/tags/v${version}^{}`], { encoding: "utf8" });
const header = {
  schemaVersion: "ebb.metrics.v1",
  measuredAt: new Date().toISOString(),
  commit: tag.split("\t")[0] || null,
  run: id ? `${server}/${repository}/actions/runs/${id}` : null,
  version,
  packageDigest: { integrity },
};
mkdirSync(out, { recursive: true });
for (const [name, scenario] of Object.entries({ graph, xray })) {
  const result = await scenario();
  const record = { ...header, ...result, result: result.failures.length ? "fail" : "pass" };
  writeFileSync(join(out, `${name}-${version}.json`), `${JSON.stringify(record, null, 2)}\n`);
  console.log(name, record.result, result.failures.slice(0, 20));
  if (result.failures.length) process.exitCode = 1;
}
