// Size and lookup time of the line index on a real registry crawl, in Node.js, Chromium, Go and Python.
// Usage: npm run bench:line-index -- [work-directory]
// The directory caches the crawl artifacts and reader checkouts; point EBB_GO_DIR or EBB_PYTHON_DIR at your own.
import { createHash } from "node:crypto";
import { createReadStream, existsSync } from "node:fs";
import { mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { createInterface } from "node:readline";
import { createGunzip } from "node:zlib";
import * as esbuild from "esbuild";
import { chromium } from "playwright";
import { openLineIndex } from "../src/line-index.js";
import { lineStates } from "../tools/importers/line-states.js";
import type { PackageRecord } from "../tools/importers/registry-crawl.js";
import { metric } from "../tools/metrics/header.js";
import { capture } from "../tools/process/exec.js";
import { buildLineIndex, type IndexRow } from "../tools/release/build-line-index.js";
import { crawlRegistries } from "../tools/top-packages/sources.js";

/** The crawl of main's top-package cohort that the committed numbers come from. */
const RUN = "52094990224";
const AS_OF = "2026-12-27";
const OUT = "metrics/line-index/benchmark.json";
const LOOKUPS = 2000;

const work = resolve(process.argv[2] ?? join(tmpdir(), "ebb-line-index-bench"));
const inputs: Record<string, string> = {};
const plain: IndexRow[] = [];
const withDependencies: IndexRow[] = [];
for (const registry of crawlRegistries) {
  const directory = join(work, "crawl", registry);
  const file = join(directory, `${registry}.jsonl.gz`);
  if (!existsSync(file))
    capture("gh", ["run", "download", RUN, "--repo", "velella-sh/ebb", "--name", `registry-crawl-${registry}`, "--dir", directory]);
  const hash = createHash("sha256");
  for await (const chunk of createReadStream(file)) hash.update(chunk as Buffer);
  inputs[registry] = hash.digest("hex");
  const input = createInterface({ input: createReadStream(file).pipe(createGunzip()), crlfDelay: Infinity });
  for await (const text of input) {
    const record = JSON.parse(text) as PackageRecord;
    for (const row of lineStates(registry, record, AS_OF)) {
      plain.push(row);
      withDependencies.push({ ...row, dependencies: record.lines![row.line]!.dependencies });
    }
  }
}

const size = (file: Buffer, packages: number) => ({
  bytes: file.length,
  bytesPerPackage: Number((file.length / packages).toFixed(1)),
});
const index = buildLineIndex(plain);
const packages = [...new Set(plain.map((row) => row.purl))].sort();
const step = Math.max(1, Math.floor(packages.length / LOOKUPS));
const purls = packages.filter((_, at) => at % step === 0).slice(0, LOOKUPS);
const indexFile = join(work, "index.idx");
const purlFile = join(work, "purls.json");
await mkdir(work, { recursive: true });
await writeFile(indexFile, index);
await writeFile(purlFile, JSON.stringify(purls));

/** Runs in Node.js and, bundled, in the browser: open once, then time each lookup. */
async function measure(open: typeof openLineIndex, bytes: Uint8Array, keys: readonly string[]) {
  let start = performance.now();
  const opened = await open(bytes);
  const openMs = performance.now() - start;
  const times: number[] = [];
  const answers: string[] = [];
  for (const key of keys) {
    start = performance.now();
    const states = await opened.lookup(key);
    times.push((performance.now() - start) * 1000);
    for (const s of states) answers.push([s.purl, s.line, s.state, s.date, s.url, s.observed].join("|"));
  }
  times.sort((a, b) => a - b);
  return { openMs, medianUs: times[times.length >> 1]!, p95Us: times[Math.floor(times.length * 0.95)]!, answers };
}
type Measurement = Awaited<ReturnType<typeof measure>>;

const results: Record<string, Measurement> = {};
const versions: Record<string, string> = { node: process.version };
results.node = await measure(openLineIndex, index, purls);

const bundle = await esbuild.build({
  entryPoints: ["dist/src/line-index.js"],
  bundle: true,
  format: "iife",
  globalName: "ebb",
  write: false,
});
const browser = await chromium.launch();
try {
  const page = await browser.newPage();
  await page.addScriptTag({ content: bundle.outputFiles[0]!.text });
  await page.addScriptTag({ content: `window.measure = ${measure.toString()}` });
  results.browser = await page.evaluate(
    ([base64, keys]) => {
      const bytes = Uint8Array.from(atob(base64), (char) => char.charCodeAt(0));
      const scope = globalThis as unknown as { measure: typeof measure; ebb: { openLineIndex: typeof openLineIndex } };
      return scope.measure(scope.ebb.openLineIndex, bytes, keys);
    },
    [index.toString("base64"), purls] as const,
  );
  versions.browser = `Chromium ${browser.version()}`;
} finally {
  await browser.close();
}

function checkout(name: "ebb-go" | "ebb-python", override: string | undefined): string {
  const directory = override ? resolve(override) : join(work, name);
  if (!existsSync(directory)) capture("gh", ["repo", "clone", `velella-sh/${name}`, directory, "--", "--depth=1"]);
  return directory;
}
const goDirectory = checkout("ebb-go", process.env.EBB_GO_DIR);
const pythonDirectory = checkout("ebb-python", process.env.EBB_PYTHON_DIR);
const revision = (directory: string) => capture("git", ["-C", directory, "rev-parse", "HEAD"]);
const readers = { "ebb-go": revision(goDirectory), "ebb-python": revision(pythonDirectory) };

const goProgram = join(work, "go-bench");
await rm(goProgram, { recursive: true, force: true });
await mkdir(goProgram, { recursive: true });
await writeFile(
  join(goProgram, "main.go"),
  `package main

import (
	"encoding/json"
	"os"
	"slices"
	"strings"
	"time"

	ebb "github.com/velella-sh/ebb-go"
)

func main() {
	data, _ := os.ReadFile(os.Args[1])
	text, _ := os.ReadFile(os.Args[2])
	var purls []string
	if err := json.Unmarshal(text, &purls); err != nil {
		panic(err)
	}
	start := time.Now()
	index, err := ebb.OpenLineIndex(data)
	if err != nil {
		panic(err)
	}
	openMs := float64(time.Since(start).Nanoseconds()) / 1e6
	times := make([]float64, 0, len(purls))
	answers := []string{}
	for _, purl := range purls {
		start = time.Now()
		states, err := index.Lookup(purl)
		if err != nil {
			panic(err)
		}
		times = append(times, float64(time.Since(start).Nanoseconds())/1e3)
		for _, s := range states {
			answers = append(answers, strings.Join([]string{s.PURL, s.Line, s.State, s.Date, s.URL, s.Observed}, "|"))
		}
	}
	slices.Sort(times)
	json.NewEncoder(os.Stdout).Encode(map[string]any{"openMs": openMs, "medianUs": times[len(times)/2], "p95Us": times[len(times)*95/100], "answers": answers})
}
`,
);
capture("go", ["mod", "init", "bench"], { cwd: goProgram });
capture("go", ["mod", "edit", `-replace=github.com/velella-sh/ebb-go=${goDirectory}`], { cwd: goProgram });
capture("go", ["mod", "tidy"], { cwd: goProgram });
results.go = JSON.parse(capture("go", ["run", ".", indexFile, purlFile], { cwd: goProgram })) as Measurement;
versions.go = capture("go", ["env", "GOVERSION"]);

const pythonProgram = join(work, "bench.py");
await writeFile(
  pythonProgram,
  `import json, sys, time
from velella_ebb import open_line_index

data = open(sys.argv[1], "rb").read()
purls = json.load(open(sys.argv[2]))
start = time.perf_counter()
index = open_line_index(data)
open_ms = (time.perf_counter() - start) * 1e3
times, answers = [], []
for purl in purls:
    start = time.perf_counter()
    states = index.lookup(purl)
    times.append((time.perf_counter() - start) * 1e6)
    answers += ["|".join((s.purl, s.line, s.state, s.date, s.url, s.observed)) for s in states]
times.sort()
print(json.dumps({"openMs": open_ms, "medianUs": times[len(times) // 2], "p95Us": times[len(times) * 95 // 100], "answers": answers}))
`,
);
results.python = JSON.parse(
  capture("python3", [pythonProgram, indexFile, purlFile], {
    env: { ...process.env, PYTHONPATH: join(pythonDirectory, "src") },
  }),
) as Measurement;
versions.python = capture("python3", ["--version"]);

const answers = results.node.answers.join("\n");
for (const [name, result] of Object.entries(results))
  if (result.answers.join("\n") !== answers) throw new Error(`${name} answers differ from Node.js`);

const round = (value: number) => Number(value.toFixed(2));
const report = metric({
  date: new Date().toISOString().slice(0, 10),
  checkout: capture("git", ["rev-parse", "HEAD"]),
  crawl: { run: `https://github.com/velella-sh/ebb/actions/runs/${RUN}`, asOf: AS_OF, sha256: inputs },
  machine: { platform: process.platform, arch: process.arch, ...versions },
  readers,
  packages: packages.length,
  lines: plain.length,
  size: size(index, packages.length),
  sizeWithDependencies: size(buildLineIndex(withDependencies), packages.length),
  lookups: purls.length,
  answersSha256: createHash("sha256").update(answers).digest("hex"),
  environments: Object.fromEntries(
    Object.entries(results).map(([name, { openMs, medianUs, p95Us }]) => [
      name,
      { openMs: round(openMs), medianUs: round(medianUs), p95Us: round(p95Us) },
    ]),
  ),
});
await mkdir("metrics/line-index", { recursive: true });
await writeFile(OUT, `${JSON.stringify(report, null, 2)}\n`);
console.log(JSON.stringify(report, null, 2));
