import { metric } from "../metrics/header.js";
import { spawn } from "node:child_process";
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { parseArgs, stripVTControlCharacters } from "node:util";

const PACKAGE = "@velella/ebb";
export const QUICKSTART_PURL = "pkg:npm/request@2.88.2";
const npmDirectory = process.env.npm_execpath
  ? dirname(process.env.npm_execpath)
  : join(
      dirname(process.execPath),
      process.platform === "win32" ? "node_modules" : "../lib/node_modules",
      "npm",
      "bin",
    );
const npm = join(npmDirectory, "npm-cli.js");
const npx = join(npmDirectory, "npx-cli.js");

const parts = ["fetchAndExtract", "startup", "coldCheck"] as const;
type Part = (typeof parts)[number];

interface Summary {
  medianMs: number;
  minMs: number;
  maxMs: number;
}

export interface Measurement {
  os: NodeJS.Platform;
  architecture: string;
  nodeVersion: string;
  packageVersion: string;
  samples: Record<Part, number[]>;
}

interface Report {
  date: string;
  packageVersion: string;
  runUrl: string;
  recording?: string;
  candidate?: boolean;
  runners: Measurement[];
}

interface CommandResult {
  exit: number | null;
  output: string;
  elapsed: number;
  firstOutput: number | undefined;
}

function run(script: string, args: string[], cwd: string, env: NodeJS.ProcessEnv): Promise<CommandResult> {
  const started = performance.now();
  return new Promise((fulfill, reject) => {
    const child = spawn(process.execPath, [script, ...args], { cwd, env, stdio: ["ignore", "pipe", "pipe"] });
    const output: Buffer[] = [];
    let firstOutput: number | undefined;
    child.stdout.on("data", (chunk: Buffer) => {
      firstOutput ??= performance.now() - started;
      output.push(chunk);
    });
    child.stderr.on("data", (chunk: Buffer) => output.push(chunk));
    child.on("error", reject);
    child.on("close", (exit) =>
      fulfill({
        exit,
        output: Buffer.concat(output).toString("utf8"),
        elapsed: performance.now() - started,
        firstOutput,
      }),
    );
  });
}

function expect(result: CommandResult, exit: number, output: RegExp, command: string): void {
  if (result.exit !== exit || !output.test(result.output)) {
    throw new Error(`${command} exited ${result.exit}: ${result.output.trim()}`);
  }
}

function semver(version: string): string {
  if (!/^\d+\.\d+\.\d+(?:-[0-9A-Za-z]+(?:[.-][0-9A-Za-z]+)*)?$/.test(version)) {
    throw new Error("Provide an exact npm package version.");
  }
  return version;
}

export async function measure(packageVersion: string, tarball?: string): Promise<Measurement> {
  const version = semver(packageVersion);
  const target = tarball === undefined ? `${PACKAGE}@${version}` : resolve(tarball);
  const samples: Record<Part, number[]> = { fetchAndExtract: [], startup: [], coldCheck: [] };
  for (let trial = 0; trial < 5; trial++) {
    const cwd = await mkdtemp(join(tmpdir(), "ebb-quickstart-"));
    const env = {
      ...process.env,
      EBB_DATA_DIR: join(cwd, "ebb-data"),
      npm_config_cache: join(cwd, "npm-cache"),
      npm_config_registry: "https://registry.npmjs.org/",
      NO_COLOR: "1",
    };
    try {
      const fetched = await run(npm, ["cache", "add", target], cwd, env);
      expect(fetched, 0, /^/u, "npm cache add");
      const installed = await run(
        npm,
        ["install", "--offline", "--ignore-scripts", "--no-audit", "--no-fund", "--no-save", target],
        cwd,
        env,
      );
      expect(installed, 0, /^/u, "npm install --offline");

      const bin = join(cwd, "node_modules", PACKAGE, "dist", "src", "bin.js");
      const startup = await run(bin, ["--version"], cwd, env);
      expect(startup, 0, /^ebb\s+\S+\s*$/u, "ebb --version");
      if (startup.output.trim() !== `ebb ${version}` || startup.firstOutput === undefined) {
        throw new Error(`The installed bin did not report Ebb ${version}.`);
      }

      // npm exec uses the local installation if it exists. Use a second empty cwd and cache for the actual cold command.
      const cold = join(cwd, "cold");
      await mkdir(cold);
      const command =
        tarball === undefined
          ? ["-y", target, "check", QUICKSTART_PURL]
          : ["-y", "--package", target, "ebb", "check", QUICKSTART_PURL];
      const full = await run(npx, command, cold, {
        ...env,
        npm_config_cache: join(cold, "npm-cache"),
      });
      expect(full, 1, /npm\.package\.request\.deprecated/u, "npx ebb check");

      // cache add measures the registry fetch/cache write; offline install isolates extraction and npm's local setup.
      samples.fetchAndExtract.push(fetched.elapsed + installed.elapsed);
      samples.startup.push(startup.firstOutput);
      samples.coldCheck.push(full.elapsed);
      console.log(`Run ${trial + 1} cold check: ${Math.round(full.elapsed)} ms`);
    } finally {
      await rm(cwd, { force: true, recursive: true });
    }
  }
  return {
    os: process.platform,
    architecture: process.arch,
    nodeVersion: process.version,
    packageVersion: version,
    samples,
  };
}

export function summarize(values: readonly number[]): Summary {
  if (values.length !== 5 || values.some((value) => !Number.isFinite(value) || value <= 0)) {
    throw new Error("Quickstart timings must contain five positive measurements.");
  }
  const sorted = [...values].sort((a, b) => a - b).map(Math.round);
  return { medianMs: sorted[2]!, minMs: sorted[0]!, maxMs: sorted[4]! };
}

export function checkBudget(report: Report, limits: Readonly<Record<string, number>>): void {
  for (const runner of report.runners) {
    const timing = summarize(runner.samples.coldCheck);
    const limit = limits[runner.os];
    if (limit === undefined || !Number.isFinite(limit) || limit <= 0 || timing.medianMs > limit) {
      throw new Error(`${runner.os}: cold median ${timing.medianMs} ms exceeds budget ${limit ?? "(unset)"} ms.`);
    }
  }
}

export function render(report: Report): string {
  const rows = [...report.runners]
    .sort((a, b) => a.os.localeCompare(b.os))
    .map((runner) => {
      const timing = summarize(runner.samples.coldCheck);
      return `| ${runner.os} ${runner.architecture} | ${runner.nodeVersion} | ${timing.medianMs} | ${timing.minMs}–${timing.maxMs} |`;
    });
  const result = [
    `Cold-start measurements for Ebb \`${report.packageVersion}\`${report.candidate ? " candidate" : ""} on ${report.date}. Each runner used five fresh npm caches. [CI run](${report.runUrl})`,
    "",
    "| Runner | Node | Median (ms) | Range (ms) |",
    "| --- | --- | ---: | ---: |",
    ...rows,
  ];
  if (report.recording) result.push("", `![Recorded Ebb quickstart](${report.recording})`);
  return result.join("\n");
}

export function recordingSvg(transcript: string): string {
  const clean = stripVTControlCharacters(transcript).replaceAll("\r", "");
  const rows = clean.split("\n");
  const last = [...rows].reverse().findIndex((row) => row.includes("npx -y") && row.includes(QUICKSTART_PURL));
  if (last < 0) throw new Error("VHS did not record the quickstart command.");
  const start = rows.length - 1 - last;
  const command = rows[start]!;
  const end = rows.findIndex((row, index) => index > start && /^Data: bundled \(/u.test(row));
  const result = end < 0 ? [] : rows.slice(start + 1, end + 1).filter((row) => row.trim());
  if (!result.some((row) => row.includes("npm.package.request.deprecated"))) {
    throw new Error("VHS did not record the lifecycle verdict.");
  }
  const lines = [`$ ${command.slice(command.indexOf("npx -y"))}`, ...result];
  const xml = (line: string) => line.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
  const formatLine = (line: string, index: number): string => {
    const y = index === 0 ? 0 : index * 18 + 2;
    if (line.startsWith("$ ")) {
      return `<text y="${y}"><tspan class="prompt">$</tspan> <tspan class="cmd">${xml(line.slice(2))}</tspan></text>`;
    }
    if (line.startsWith("✖ ")) {
      return `<text y="${y}"><tspan class="err">${xml(line)}</tspan></text>`;
    }
    const rule = /^( {2}Rule: )(\S+)(.*)$/u.exec(line);
    if (rule) {
      return `<text y="${y}" fill="#bac2de">${xml(rule[1]!)}<tspan class="rule">${xml(rule[2]!)}</tspan>${xml(rule[3]!)}</text>`;
    }
    const replacement = /^( {2}Replacement: )(.*)$/u.exec(line);
    if (replacement) {
      return `<text y="${y}" fill="#bac2de">${xml(replacement[1]!)}<tspan class="rec">${xml(replacement[2]!)}</tspan></text>`;
    }
    if (line.startsWith("    - ") || line.startsWith("Data: ")) {
      return `<text y="${y}" class="muted">${xml(line)}</text>`;
    }
    return `<text y="${y}" fill="#bac2de">${xml(line)}</text>`;
  };
  const width = 860;
  const height = 84 + lines.length * 18;
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}">`,
    "<title>Recorded Ebb quickstart</title>",
    "<defs>",
    "  <style>",
    "    .window-bg { fill: #1e1e2e; rx: 10px; }",
    "    .title-bar { fill: #181825; }",
    "    .btn-red { fill: #f38ba8; }",
    "    .btn-yellow { fill: #f9e2af; }",
    "    .btn-green { fill: #a6e3a1; }",
    '    .title-text { fill: #cdd6f4; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; font-size: 13px; font-weight: 500; }',
    '    .term-text { font-family: "JetBrains Mono", Menlo, Monaco, "Courier New", monospace; font-size: 13px; line-height: 1.45; }',
    "    .prompt { fill: #a6e3a1; font-weight: bold; }",
    "    .cmd { fill: #cdd6f4; font-weight: 600; }",
    "    .err { fill: #f38ba8; font-weight: bold; }",
    "    .muted { fill: #6c7086; }",
    "    .rule { fill: #89b4fa; }",
    "    .rec { fill: #f9e2af; font-weight: bold; }",
    "  </style>",
    "</defs>",
    `<rect class="window-bg" width="${width}" height="${height}"/>`,
    `<rect class="title-bar" width="${width}" height="38" rx="10"/>`,
    `<rect class="title-bar" y="28" width="${width}" height="10"/>`,
    '<circle class="btn-red" cx="24" cy="19" r="6"/>',
    '<circle class="btn-yellow" cx="44" cy="19" r="6"/>',
    '<circle class="btn-green" cx="64" cy="19" r="6"/>',
    '<text class="title-text" x="430" y="24" text-anchor="middle">terminal — ebb demo</text>',
    '<g class="term-text" transform="translate(24, 62)" xml:space="preserve">',
    ...lines.map(formatLine),
    "</g>",
    "</svg>",
    "",
  ].join("\n");
}

async function main(): Promise<void> {
  const { values, positionals } = parseArgs({
    options: {
      version: { type: "string" },
      tarball: { type: "string" },
      out: { type: "string" },
      date: { type: "string" },
      run: { type: "string" },
      recording: { type: "string" },
      budget: { type: "string" },
      candidate: { type: "boolean" },
    },
    allowPositionals: true,
  });
  if (positionals[0] === "collect" && values.version && values.out) {
    const data = await measure(values.version, values.tarball);
    await writeFile(values.out, `${JSON.stringify(data, null, 2)}\n`);
    return;
  }
  if (positionals[0] === "report" && positionals[1] && values.version && values.date && values.run && values.out) {
    const folder = positionals[1];
    const runners = await Promise.all(
      (await readdir(folder))
        .filter((file) => file.endsWith(".json"))
        .map(async (file) => JSON.parse(await readFile(join(folder, file), "utf8")) as Measurement),
    );
    if (
      runners
        .map(({ os }) => os)
        .sort()
        .join(",") !== "darwin,linux,win32" ||
      runners.some((runner) => runner.packageVersion !== values.version)
    ) {
      throw new Error(
        "A report needs exactly one runner each for Linux, macOS and Windows using the specified release.",
      );
    }
    const report: Report = {
      date: values.date,
      packageVersion: semver(values.version),
      runUrl: values.run,
      ...(values.candidate && { candidate: true }),
      ...(values.recording !== undefined && { recording: values.recording }),
      runners,
    };
    for (const runner of runners) {
      for (const part of parts) {
        const summary = summarize(runner.samples[part]);
        console.log(`${runner.os} ${part}: ${summary.medianMs} ms median (${summary.minMs}–${summary.maxMs} ms)`);
      }
    }
    if (values.budget) checkBudget(report, JSON.parse(await readFile(values.budget, "utf8")) as Record<string, number>);
    await mkdir(dirname(values.out), { recursive: true });
    await writeFile(
      values.out,
      `${JSON.stringify(
        {
          ...metric(report),
          runners: runners.map((runner) => ({
            ...runner,
            summary: Object.fromEntries(parts.map((part) => [part, summarize(runner.samples[part])])),
          })),
        },
        null,
        2,
      )}\n`,
    );
    return;
  }
  if (positionals[0] === "recording" && values.out) {
    await writeFile(values.out, recordingSvg(await readFile("docs/demo/terminal.txt", "utf8")));
    return;
  }
  if (positionals[0] === "render" && positionals[1]) {
    const report = JSON.parse(await readFile(positionals[1], "utf8")) as Report;
    for (const file of ["docs/QUICKSTART.md", "docs/benchmarks.md"]) {
      const source = await readFile(file, "utf8");
      const marker = /<!-- quickstart-time -->[\s\S]*?<!-- \/quickstart-time -->/u;
      if (!marker.test(source)) throw new Error(`Missing quickstart timing markers in ${file}.`);
      await writeFile(
        file,
        source.replace(marker, () => `<!-- quickstart-time -->\n\n${render(report)}\n\n<!-- /quickstart-time -->`),
      );
    }
    return;
  }
  throw new Error("Expected collect, report, recording, or render with the necessary arguments.");
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) await main();
