/** Post-release acceptance: run the 0.3.3 scenarios against the exact package published on npm. */
import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { chromium } from "playwright";
import { quickstartScript } from "../docs-examples/quickstart.js";

const [prefix, out] = process.argv.slice(2);
if (!prefix || !out) throw new Error("Usage: accept-published.js <npm ci prefix> <directory>");

// The prefix is installed from a lockfile, so npm has already verified the package against this integrity.
const lock = JSON.parse(readFileSync(join(prefix, "package-lock.json"), "utf8")) as {
  packages: Record<string, { version: string; integrity: string }>;
};
const { version, integrity } = lock.packages["node_modules/@velella/ebb"]!;
const bin = resolve(prefix, "node_modules/@velella/ebb/dist/src/bin.js");
const temporary = () => mkdtempSync(join(tmpdir(), "ebb-accept-"));

/** `check` exits 1 when it has a finding, so only another code is a failure. */
function cli(args: string[], env: NodeJS.ProcessEnv, cwd?: string): string {
  const run = spawnSync(process.execPath, args, { cwd, env, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  if (run.status !== 0 && run.status !== 1) throw new Error(`${args.join(" ")}: exit ${run.status}\n${run.stderr}`);
  return run.stdout;
}

interface Scenario {
  dataVersion: string | null;
  indexBytes: number | null;
  failures: string[];
  [key: string]: unknown;
}

interface Answer {
  status: string;
  matches: { ruleId: string; date: string | null; sources: { url: string }[] }[];
  lineState?: { state: string; date: string; url: string };
}

// accept-readers: each published guide runs from an empty home and gives the JavaScript answer.
function readers(): Scenario {
  const failures: string[] = [];
  let dataVersion: string | null = null;
  const guides = ["python", "go"].map((guide) => {
    const cwd = temporary();
    const { script } = quickstartScript(readFileSync(`docs/${guide}.md`, "utf8").replaceAll("\r\n", "\n"));
    const output = execFileSync("bash", ["-euo", "pipefail", "-c", script], {
      cwd,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "inherit"],
      env: { PATH: process.env.PATH, HOME: cwd, GOFLAGS: "-modcacherw" },
      timeout: 600_000,
    });
    // The same signed bundle the guide downloaded, read by the published JavaScript package.
    const env = { ...process.env, EBB_DATA_DIR: join(cwd, "javascript") };
    const ebb = (...args: string[]) => cli([bin, ...args], env, cwd);
    ebb("update", "--offline", "--from", "ebb-data-latest.json");
    // Pinned: without it the CLI prefers its bundled data when that is newer than the download.
    dataVersion = (
      JSON.parse(readFileSync(join(cwd, "ebb-data-latest.json"), "utf8")) as { manifest: { version: string } }
    ).manifest.version;
    const javascript = JSON.parse(
      ebb("check", "pkg:npm/next", "12.3.4", "--json", "--data-version", dataVersion),
    ) as Answer;
    const expected = [
      javascript.status,
      ...javascript.matches.flatMap((match) => [match.ruleId, match.date ?? "", match.sources[0]!.url]),
    ];
    if (!javascript.matches.length) failures.push(`${guide}: JavaScript matched no rule`);
    for (const value of expected) {
      if (!output.includes(value)) failures.push(`${guide}: output has no ${value}`);
    }
    return { guide, output: output.trim().split("\n").slice(-4), javascript: expected };
  });
  return { dataVersion, indexBytes: null, guides, failures };
}

// accept-demo: the public page answers an example and an SBOM, and no request names a package.
async function demo(): Promise<Scenario> {
  const page = "https://velella.sh/ebb/time-slider/";
  const sbom = join(temporary(), "bom.json");
  const components = [
    ["left-pad", "pkg:npm/left-pad@1.3.0"],
    ["urllib3", "pkg:pypi/urllib3@1.26.0"],
  ];
  writeFileSync(
    sbom,
    JSON.stringify({
      bomFormat: "CycloneDX",
      specVersion: "1.6",
      version: 1,
      components: components.map(([name, purl]) => ({ type: "library", name, purl })),
    }),
  );
  const names = [...components.map(([name]) => name!), "paperclip", "devise", "sidekiq"];
  const failures: string[] = [];
  const sent: string[] = [];
  let indexBytes: number | null = null;
  let dataVersion: string | null = null;
  const browser = await chromium.launch();
  const runs = [];
  try {
    for (const [scenario, url, expected] of [
      ["example", `${page}?input=rails`, ["paperclip", "devise"]],
      ["sbom", page, ["left-pad", "urllib3"]],
    ] as const) {
      const tab = await browser.newPage();
      tab.on("request", (request) => sent.push(`${request.url()} ${request.postData() ?? ""}`));
      tab.on("response", async (response) => {
        if (/\/lines\.[^/]*idx$/u.test(response.url())) indexBytes = (await response.body()).length;
      });
      await tab.goto(url, { waitUntil: "networkidle" });
      if (scenario === "sbom") await tab.locator("[data-tool-file-input]").setInputFiles(sbom);
      await tab.locator("[data-tool-run]").click();
      const result = tab.locator("[data-tool-result] table").first();
      await result.waitFor();
      const text = await result.innerText();
      const status = await tab.locator("[data-tool-status]").innerText();
      dataVersion = /in data ([\d.]+\d)/u.exec(status)?.[1] ?? null;
      for (const name of expected) if (!text.includes(name)) failures.push(`${scenario}: no row for ${name}`);
      // The analytics beacon reports on page hide; give it that chance before closing.
      await tab.goto("about:blank", { waitUntil: "networkidle" });
      await tab.close();
      runs.push({ scenario, status });
    }
  } finally {
    await browser.close();
  }
  for (const request of sent) {
    const found = names.filter((name) => decodeURIComponent(request).includes(name));
    if (found.length) failures.push(`request names ${found.join(", ")}: ${request.slice(0, 200)}`);
  }
  const hosts = [...new Set(sent.map((request) => new URL(request.split(" ")[0]!).host))].filter(Boolean);
  return { dataVersion, indexBytes, page, runs, requests: sent.length, hosts, failures };
}

// Every connection goes through Socket.connect, fetch included.
const noNetwork = `data:text/javascript,import net from "node:net"; net.Socket.prototype.connect = () => { throw new Error("network used"); };`;

// accept-engine: line states from the published index, with the network closed. Null until one is published.
async function engine(): Promise<Scenario | null> {
  const url = "https://github.com/velella-sh/ebb/releases/download/data-latest/ebb-lines-latest.idx";
  const response = await fetch(url, { signal: AbortSignal.timeout(60_000) });
  if (response.status === 404) return null;
  if (!response.ok) throw new Error(`${url} returned HTTP ${response.status}`);
  const file = join(temporary(), "lines.idx");
  writeFileSync(file, Buffer.from(await response.arrayBuffer()));
  const env = { ...process.env, EBB_DATA_DIR: temporary(), EBB_OFFLINE: "1" };
  const failures: string[] = [];
  const lines = (
    [
      ["pkg:npm/webpack", "4.47.0", "superseded"],
      ["pkg:npm/request", "2.88.2", "quiet"],
      ["pkg:pypi/pydantic", "1.10.0", "active"],
    ] as const
  ).map(([purl, release, state]) => {
    const args = ["--import", noNetwork, bin, "check", purl, release, "--json", "--lines", file];
    const found = (JSON.parse(cli(args, env)) as Answer).lineState;
    if (found?.state !== state) failures.push(`${purl}: ${found?.state ?? "no line state"}, expected ${state}`);
    if (found && !(found.date && found.url.startsWith("https://"))) failures.push(`${purl}: no date or link`);
    return { purl, version: release, lineState: found ?? null };
  });
  const dataVersion = (JSON.parse(cli([bin, "data-status", "--json"], env)) as { version: string }).version;
  return { dataVersion, indexBytes: statSync(file).size, index: url, lines, failures };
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
for (const [name, scenario] of Object.entries({ readers, demo, engine })) {
  const result = await scenario();
  if (!result) {
    console.log(`::warning::${name}: data-latest has no line index yet, so this scenario did not run.`);
    continue;
  }
  const record = { ...header, ...result, result: result.failures.length ? "fail" : "pass" };
  writeFileSync(join(out, `${name}-${version}.json`), `${JSON.stringify(record, null, 2)}\n`);
  console.log(name, record.result, result.failures.slice(0, 20));
  if (result.failures.length) process.exitCode = 1;
}
