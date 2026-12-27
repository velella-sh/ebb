// Run every tool on the pinned SBOMs and compare with the committed results. Method: docs/open-benchmark.md
// Usage: node dist/bench/open-benchmark/run.js [--write] | lines <crawl-directory>
import { createHash } from "node:crypto";
import { createReadStream, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { createInterface } from "node:readline";
import { pathToFileURL } from "node:url";
import { isDeepStrictEqual } from "node:util";
import { createGunzip, gunzipSync, gzipSync } from "node:zlib";
import type { ReleaseLineState } from "../../src/line-states.js";
import { lineStates } from "../../tools/importers/line-states.js";
import type { PackageRecord } from "../../tools/importers/registry-crawl.js";
import { metric } from "../../tools/metrics/header.js";
import { capture, check, isMain, networkless, run, sha256 } from "../../tools/process/exec.js";
import type { CrawlRegistry } from "../../tools/top-packages/sources.js";
import {
  type Answer,
  type Component,
  components,
  disagreements,
  endOfLifeAnswer,
  endOfLifeCycles,
  nothing,
  type Row,
  TOOLS,
  type Tool,
  tally,
} from "./compare.js";

interface Inputs {
  asOf: string;
  ebb: { repository: string; commit: string };
  sboms: { repository: string; commit: string; files: Record<string, string> };
  endoflife: { repository: string; commit: string };
  trivy: Binary;
  grype: Binary;
  crawl: { run: string; files: Record<string, string> };
}
interface Binary {
  version: string;
  repository: string;
  archives: Record<"darwin_arm64" | "linux_amd64", { file: string; sha256: string }>;
}

const INPUTS = "bench/open-benchmark/inputs.json";
const LINES = "bench/open-benchmark/line-states.jsonl.gz";
const RESULTS = "metrics/benchmark/open-benchmark.json";

/** A checkout of exactly one public commit; git verifies the content against the SHA. */
function checkout(work: string, name: string, { repository, commit }: { repository: string; commit: string }) {
  const directory = join(work, `${name}-${commit}`);
  if (!existsSync(join(directory, ".git"))) {
    run("git", ["init", "--quiet", directory]);
    run("git", ["-C", directory, "fetch", "--quiet", "--depth", "1", `https://github.com/${repository}`, commit]);
    run("git", ["-C", directory, "checkout", "--quiet", "FETCH_HEAD"]);
  }
  check(capture("git", ["-C", directory, "rev-parse", "HEAD"]) === commit, `Wrong commit in ${directory}.`);
  return directory;
}

function binary(work: string, name: "trivy" | "grype", { version, repository, archives }: Binary) {
  const platform = process.platform === "darwin" && process.arch === "arm64" ? "darwin_arm64" : "linux_amd64";
  check(platform === "darwin_arm64" || (process.platform === "linux" && process.arch === "x64"), "Unsupported platform.");
  const archive = archives[platform];
  const directory = join(work, `${name}-${version}`);
  const target = join(directory, archive.file);
  mkdirSync(directory, { recursive: true });
  if (!existsSync(target)) {
    const url = `https://github.com/${repository}/releases/download/v${version}/${archive.file}`;
    run("curl", ["--fail", "--silent", "--show-error", "--location", "--retry", "2", url, "--output", target]);
  }
  check(sha256(target) === archive.sha256, `Pinned ${name} SHA-256 does not match.`);
  run("tar", ["-xzf", target, "-C", directory, name]);
  return join(directory, name);
}

async function ebbAnswers(work: string, inputs: Inputs) {
  const directory = checkout(work, "ebb", inputs.ebb);
  if (!existsSync(join(directory, "dist/src/index.js"))) {
    run("npm", ["ci", "--ignore-scripts", "--no-audit", "--no-fund"], { cwd: directory });
    run("npm", ["run", "build"], { cwd: directory });
  }
  const ebb = (await import(pathToFileURL(join(directory, "dist/src/index.js")).href)) as typeof import("../../src/index.js");
  const states = gunzipSync(readFileSync(LINES))
    .toString()
    .split("\n")
    .filter(Boolean)
    .map((line) => JSON.parse(line) as ReleaseLineState);
  const { readSbom } = (await import(
    pathToFileURL(join(directory, "dist/src/entry/sbom.js")).href
  )) as typeof import("../../src/entry/sbom.js");
  const byPurl = new Map<string, ReleaseLineState[]>();
  for (const state of states) byPurl.set(state.purl, [...(byPurl.get(state.purl) ?? []), state]);
  const reads = (sbom: unknown) => {
    try {
      readSbom(sbom);
      return true;
    } catch {
      return false;
    }
  };
  const answer = ({ purl, version }: Component): Answer => {
    const result = ebb.check(purl, version, { asOf: inputs.asOf, lineStates: byPurl.get(purl) ?? [] });
    const lineState = "lineState" in result ? result.lineState?.state : undefined;
    return {
      hasData: result.status !== "no-data" || lineState !== undefined,
      ended: result.matches.some(
        ({ event, date }) => (event === "end-of-life" || event === "unsupported") && (!date || date <= inputs.asOf),
      ),
      deprecated: result.matches.some(({ event }) => event === "deprecated" || event === "removed"),
      ...(lineState ? { lineState } : {}),
    };
  };
  return { answer, reads };
}

/** Lifecycle answers of the scanners, which exist only for operating system releases. */
function scanners(work: string, inputs: Inputs) {
  const trivy = binary(work, "trivy", inputs.trivy);
  const grype = binary(work, "grype", inputs.grype);
  const trivyCache = join(work, "trivy-db");
  const env: NodeJS.ProcessEnv = {
    PATH: process.env.PATH,
    HOME: work,
    GRYPE_DB_CACHE_DIR: join(work, "grype-db"),
    GRYPE_CHECK_FOR_APP_UPDATE: "false",
  };
  // Trivy's default mirror refuses some regions; the project publishes the same database on ghcr.io.
  const repository = ["--db-repository", "ghcr.io/aquasecurity/trivy-db:2"];
  run(trivy, ["image", "--download-db-only", "--quiet", "--cache-dir", trivyCache, ...repository], { env });
  run(grype, ["db", "update", "--quiet"], { env });
  const offline = networkless();
  // sudo drops the environment, so it is set again inside the isolated command.
  const scan = (args: string[], extra: NodeJS.ProcessEnv = {}) => {
    const variables = Object.entries({ ...env, ...extra }).map(([name, value]) => `${name}=${value}`);
    return JSON.parse(capture(offline[0]!, [...offline.slice(1), "env", "-i", ...variables, ...args]));
  };
  return (file: string) => {
    const t = scan([
      trivy,
      "sbom",
      "--quiet",
      "--cache-dir",
      trivyCache,
      "--skip-db-update",
      "--skip-version-check",
      "--offline-scan",
      "--format",
      "json",
      "--list-all-pkgs",
      file,
    ]);
    const g = scan([grype, `sbom:${file}`, "--quiet", "-o", "json"], {
      GRYPE_DB_AUTO_UPDATE: "false",
      GRYPE_DB_VALIDATE_AGE: "false",
    });
    const read: number = (t.Results ?? []).reduce((sum: number, r: any) => sum + (r.Packages?.length ?? 0), 0);
    check(read > 0 && g.source, `A scanner did not read ${file}.`);
    // Neither has a lifecycle field for a library. An operating system answer would need a per-package rule here.
    check(!t.Metadata?.OS?.EOSL && !g.alertsByPackage?.length, `Unexpected operating system lifecycle in ${file}.`);
  };
}

async function benchmark(write: boolean) {
  const inputs: Inputs = JSON.parse(readFileSync(INPUTS, "utf8"));
  const work = resolve(process.env.EBB_BENCH_DIR || join(tmpdir(), "ebb-open-benchmark"));
  mkdirSync(work, { recursive: true });
  const sbomDirectory = checkout(work, "sboms", inputs.sboms);
  const products = join(checkout(work, "endoflife", inputs.endoflife), "products");
  const cycles = endOfLifeCycles(
    readdirSync(products)
      .filter((name) => name.endsWith(".md"))
      .sort()
      .map((name) => readFileSync(join(products, name), "utf8")),
  );
  const { answer: ebb, reads: ebbReader } = await ebbAnswers(work, inputs);
  const scan = scanners(work, inputs);

  const all: Row[] = [];
  const sboms: Record<string, unknown> = {};
  for (const [name, path] of Object.entries(inputs.sboms.files)) {
    const file = join(sbomDirectory, path);
    const found = components(JSON.parse(readFileSync(file, "utf8")));
    scan(file);
    const rows: Row[] = found.components.map((component) => ({
      component,
      answers: {
        ebb: ebb(component),
        "endoflife.date": endOfLifeAnswer(cycles, component, inputs.asOf),
        trivy: nothing,
        grype: nothing,
      },
    }));
    all.push(...rows);
    const { specVersion } = JSON.parse(readFileSync(file, "utf8"));
    const ebbReads = ebbReader(JSON.parse(readFileSync(file, "utf8")));
    sboms[name] = { path, specVersion, ebbReads, components: rows.length, unidentified: found.unidentified, tools: tools(rows) };
    console.log(`${name}: ${rows.length} components`);
  }

  const totals = tools(all);
  const results = metric({
    asOf: inputs.asOf,
    revision: inputs.ebb.commit,
    inputs: {
      sha256: sha256(INPUTS),
      lineStatesSha256: sha256(LINES),
    },
    components: all.length,
    totals,
    sboms,
    disagreements: disagreements(all),
  });
  const text = `${JSON.stringify(results, null, 2)}\n`;
  writeFileSync(join(work, "results.json"), text);
  console.table(totals);
  if (write) {
    mkdirSync("metrics/benchmark", { recursive: true });
    writeFileSync(RESULTS, text);
    return;
  }
  check(
    isDeepStrictEqual(JSON.parse(text), JSON.parse(readFileSync(RESULTS, "utf8"))),
    `The numbers differ from ${RESULTS}. Compare it with ${join(work, "results.json")}.`,
  );
  console.log(`Same numbers as ${RESULTS}.`);
}

const tools = (rows: readonly Row[]) =>
  Object.fromEntries(TOOLS.map((tool) => [tool, tally(rows, tool)])) as Record<Tool, ReturnType<typeof tally>>;

/** Freeze the line states of the benchmarked packages from the pinned crawl. */
async function freeze(crawl: string) {
  const inputs: Inputs = JSON.parse(readFileSync(INPUTS, "utf8"));
  const work = resolve(process.env.EBB_BENCH_DIR || join(tmpdir(), "ebb-open-benchmark"));
  mkdirSync(work, { recursive: true });
  const sbomDirectory = checkout(work, "sboms", inputs.sboms);
  const wanted = new Set(
    Object.values(inputs.sboms.files).flatMap((path) =>
      components(JSON.parse(readFileSync(join(sbomDirectory, path), "utf8"))).components.map((c) => c.purl),
    ),
  );
  const rows: string[] = [];
  for (const [registry, digest] of Object.entries(inputs.crawl.files)) {
    const file = join(crawl, `registry-crawl-${registry}`, `${registry}.jsonl.gz`);
    const hash = createHash("sha256");
    for await (const chunk of createReadStream(file)) hash.update(chunk as Buffer);
    check(hash.digest("hex") === digest, `${file} is not the pinned crawl.`);
    const input = createInterface({ input: createReadStream(file).pipe(createGunzip()), crlfDelay: Infinity });
    for await (const line of input) {
      const states = lineStates(registry as CrawlRegistry, JSON.parse(line) as PackageRecord, inputs.asOf);
      rows.push(...states.filter((state) => wanted.has(state.purl)).map((state) => JSON.stringify(state)));
    }
  }
  writeFileSync(LINES, gzipSync(`${rows.sort().join("\n")}\n`, { level: 9 }));
  console.log(`${rows.length} line states in ${LINES}`);
}

if (isMain(import.meta.url)) {
  const [command, argument] = process.argv.slice(2);
  if (command === "lines" && argument) await freeze(argument);
  else await benchmark(command === "--write");
}
