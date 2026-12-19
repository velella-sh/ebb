import { metric } from "../metrics/header.js";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

const defaultHistory = "metrics/tests/flaky.json";
const day = 24 * 60 * 60 * 1000;
type Flake = { name: string; firstSeen: string; lastSeen: string };
type History = Record<string, Flake>;
type TestRun = Record<string, { name: string; passed_on_attempt: number; children?: unknown[] }>;

export function updateFlakes(history: History, passed: TestRun, today: string) {
  const age = (since: string) => (Date.parse(today) - Date.parse(since)) / day;
  const updated = new Map(Object.entries(history));
  const observed: string[] = [];
  const overdue: string[] = [];
  for (const [id, result] of Object.entries(passed)) {
    // The runner marks a suite as retried too when one of its tests failed.
    if (result.children?.length) continue;
    const previous = updated.get(id);
    if (result.passed_on_attempt === 0) {
      // Retire an old entry after 14 days without another observed flake and a clean run of this test.
      if (previous && age(previous.lastSeen) >= 14) updated.delete(id);
      continue;
    }
    const firstSeen = previous?.firstSeen ?? today;
    const label = `${result.name} (${id})`;
    updated.set(id, { name: result.name, firstSeen, lastSeen: today });
    observed.push(label);
    if (age(firstSeen) >= 14) overdue.push(label);
  }
  return { history: Object.fromEntries(updated), observed, overdue };
}

export function runTests(files: string[], options: { history?: string; today?: string; rerun?: boolean } = {}): number {
  const directory = options.rerun ? mkdtempSync(join(tmpdir(), "ebb-test-rerun-")) : undefined;
  const state = directory && join(directory, "results.json");
  try {
    const { NODE_TEST_CONTEXT: _context, ...env } = process.env;
    const run = () => {
      const child = spawnSync(
        process.execPath,
        ["--test", ...(state ? [`--test-rerun-failures=${state}`] : []), ...files],
        {
          stdio: "inherit",
          env,
        },
      );
      if (child.error) throw child.error;
      return child.status ?? 1;
    };
    let status = run();
    if (!state) return status;
    if (status !== 0) status = run();
    const historyFile = options.history ?? defaultHistory;
    const history = JSON.parse(readFileSync(historyFile, "utf8")) as History;
    for (const key of ["schemaVersion", "measuredAt", "commit"]) delete history[key];
    const attempts = JSON.parse(readFileSync(state, "utf8")) as TestRun[];
    const results = updateFlakes(
      history,
      attempts.at(-1) ?? {},
      options.today ?? new Date().toISOString().slice(0, 10),
    );
    mkdirSync(dirname(historyFile), { recursive: true });
    writeFileSync(
      historyFile,
      `${JSON.stringify(options.history ? results.history : metric(results.history), null, 2)}\n`,
    );
    for (const label of results.observed) console.error(`Flaky test passed on retry: ${label}`);
    for (const label of results.overdue) console.error(`Flaky for at least 14 days: ${label}`);
    return results.overdue.length ? 1 : status;
  } finally {
    if (directory) rmSync(directory, { recursive: true, force: true });
  }
}

// Each file gets a fresh Node process. Only these suites append to the same CI summary.
export function partitionTests(paths: string[]) {
  const parallel: string[] = [];
  const serial: string[] = [];
  for (const path of paths.sort()) {
    const file = path.replaceAll("\\", "/");
    if (!file.endsWith(".test.ts")) continue;
    const group = file === "purl/spec.test.ts" || file === "vers/spec.test.ts" ? serial : parallel;
    group.push("dist/tests/" + file.replace(/\.ts$/, ".js"));
  }
  return { parallel, serial };
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  const options = {
    rerun: process.env.EBB_FLAKY_HISTORY !== undefined,
    ...(process.env.EBB_FLAKY_HISTORY && { history: process.env.EBB_FLAKY_HISTORY }),
  };
  const args = process.argv.slice(2);
  if (args[0] === "--suite" || args[0] === "--coverage") {
    // Discover from source so stale build products cannot resurrect deleted tests.
    const { parallel, serial } = partitionTests(readdirSync("tests", { recursive: true, encoding: "utf8" }));
    const concurrency = process.env.EBB_TEST_CONCURRENCY;
    const flags = concurrency ? [`--test-concurrency=${concurrency}`] : [];
    if (args[0] === "--coverage") {
      // A single V8 report needs one run. Disable summary writes so the spec files are independent.
      delete process.env.GITHUB_STEP_SUMMARY;
      process.exitCode = runTests([...args.slice(1), ...flags, ...parallel, ...serial]);
    } else {
      const independent = runTests([...flags, ...parallel], options);
      const shared = runTests(["--test-concurrency=1", ...serial], options);
      process.exitCode = independent || shared;
    }
  } else {
    process.exitCode = runTests(args, options);
  }
}
