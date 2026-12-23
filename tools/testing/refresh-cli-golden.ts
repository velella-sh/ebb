import { spawnSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { gunzipSync } from "node:zlib";

const directory = "tests/fixtures/cli";
const fixtures = "tests/fixtures";
const version = "2026.12.04";
const published = `${fixtures}/published-bundles/ebb-data-${version}.json`;
const purl = "pkg:npm/request@2.88.2";

// These probes specify their exact flags, including unsupported formats.
const probes = {
  "help-sbom": ["sbom", "--help"],
  "help-validate": ["validate", "--help"],
  "help-conformance": ["conformance", "--help"],
  "missing-package": ["check"],
  "missing-package-json": ["check", "--json"],
  "missing-version": ["check", "pkg:npm/request"],
  "missing-version-json": ["check", "pkg:npm/request", "--json"],
  "invalid-months": ["forecast", "--months", "0"],
  "invalid-months-json": ["forecast", "--months", "0", "--json"],
  "invalid-cache": ["cache", "unknown"],
  "unsupported-sarif": ["check", purl, "--format", "sarif"],
  "unknown-command": ["chek"],
} as const;

const commands = {
  ...probes,
  help: ["help"],
  version: ["version"],
  check: ["check", purl],
  "as-of": ["as-of", "2026-12-16", purl],
  "check-all": ["check-all", "-"],
  "sbom-enrich": ["sbom", "enrich", `${fixtures}/sbom/cyclonedx-1.7.json`],
  bridge: ["bridge", "trivy", `${directory}/trivy.json`],
  replacement: ["replacement", purl],
  versions: ["versions", "node"],
  rules: ["rules", "pkg:npm/request"],
  upcoming: ["upcoming", "--ecosystem", "nodejs", "--within", "180d"],
  forecast: ["forecast", "--ecosystem", "nodejs", "--months", "6"],
  recent: ["recent", "--ecosystem", "nodejs", "--within", "30d"],
  timeline: ["timeline", "pkg:npm/request@2.88.2", "--as-of", "2026-12-16"],
  stale: ["stale", "--ecosystem", "nodejs", "--older-than", "365d"],
  sources: ["sources", "npm.package.request.deprecated"],
  verify: ["verify"],
  update: ["update", "--offline"],
  "update-local": ["update", "--offline", "--data-version", version],
  diff: ["diff", "active", "active"],
  "decision-diff": [
    "decision-diff",
    "pkg:npm/request",
    "2.88.2",
    "--from",
    "2026-06-01",
    "--to",
    "2026-07-01",
    "--from-data",
    "bundled",
    "--to-data",
    "bundled",
  ],
  "cache-path": ["cache", "path"],
  "cache-info": ["cache", "info"],
  "cache-clear": ["cache", "clear"],
  "data-status": ["data-status"],
  "release-log": ["release-log"],
  validate: ["validate", `${directory}/declaration.json`],
  "validate-json-flag": ["validate", `${directory}/declaration.json`, "--json"],
  "conformance-producer": ["conformance", "producer", `${directory}/document.json`],
  "conformance-consumer": ["conformance", "consumer"],
  "mcp-config": ["mcp", "--print-config", "claude-code"],
  "mcp-self-test": ["mcp", "--self-test"],
  "mcp-stdio": ["mcp"],
} as const;

export function cliGoldens(
  bin = "dist/src/bin.js",
  refresh = false,
  checkOutput?: (fixture: {
    name: string;
    command: string;
    exit: number | null;
    stdout: string;
    stderr: string;
  }) => void,
): void {
  const entry = resolve(bin);
  const sourceLock = readFileSync(join(directory, "sources.lock.json"), "utf8");
  const packageVersion = (
    JSON.parse(readFileSync(join(dirname(entry), "../../package.json"), "utf8")) as {
      version: string;
    }
  ).version;
  const root = mkdtempSync(join(tmpdir(), "ebb-cli-golden-"));
  const cache = join(root, "ebb-cache");
  const bundle = join(cache, "data", version);
  const preload = join(root, "preload.mjs");
  const source = pathToFileURL(join(dirname(entry), "data-source.js")).href;
  const loader = pathToFileURL(join(dirname(entry), "data/load.js")).href;
  const paths = [
    [join(bundle, "bundle.json"), `<tmp>/ebb-cache/data/${version}/bundle.json`],
    [join(root, "report.json"), "<tmp>/report.json"],
    [cache, "<tmp>/ebb-cache"],
    [root, "<tmp>"],
    [process.cwd(), "<repo>"],
  ] as const;
  try {
    const bytes = gunzipSync(readFileSync(`${published}.gz`));
    writeFileSync(
      preload,
      `import { Socket } from "node:net";
const RealDate = Date;
const now = RealDate.parse("2026-12-16T12:00:00Z");
globalThis.Date = class extends RealDate {
  constructor(...args) { super(...(args.length ? args : [now])); }
  static now() { return now; }
};
const offline = () => { throw new Error("Network disabled in CLI goldens"); };
globalThis.fetch = offline;
Socket.prototype.connect = offline;
if (process.env.EBB_GOLDEN_PIN) {
  const { configureActiveData } = await import(${JSON.stringify(source)});
  configureActiveData({ pinnedVersion: ${JSON.stringify(version)} });
}
if (process.argv[2] === "sources") {
  const { getDataLoader, setDataLoader } = await import(${JSON.stringify(loader)});
  const active = getDataLoader();
  const lock = JSON.parse(${JSON.stringify(sourceLock)});
  setDataLoader({ ...active, readSync: (path) => path === "registry/sources.lock.json" ? lock : active.readSync(path) });
}
`,
    );
    for (const [name, args] of Object.entries(commands)) {
      for (const json of [false, true]) {
        if (checkOutput && !json) continue;
        if ((Object.hasOwn(probes, name) || name === "validate-json-flag") && json) continue;
        mkdirSync(bundle, { recursive: true });
        writeFileSync(join(bundle, "bundle.json"), bytes);
        copyFileSync(`${published}.sigstore.json`, join(bundle, "bundle.json.sigstore.json"));
        // Some commands have their own parsers; snapshot their existing response to --json as well.
        const format = json ? (name === "validate" ? ["--format", "json"] : ["--json"]) : [];
        const extra =
          name === "verify"
            ? [join(bundle, "bundle.json")]
            : name === "conformance-consumer"
              ? [
                  "--report",
                  join(root, "report.json"),
                  "--",
                  process.execPath,
                  resolve(dirname(entry), "../conformance/adapters/ebb-js.js"),
                ]
              : name === "update-local"
                ? ["--from", join(bundle, "bundle.json")]
                : [];
        const input =
          name === "mcp-stdio" ? '{"jsonrpc":"2.0","id":1,"method":"ping"}\n' : name === "check-all" ? `${purl}\n` : "";
        const result = spawnSync(process.execPath, [entry, ...args, ...format, ...extra], {
          encoding: "utf8",
          input,
          timeout: 15_000,
          env: {
            PATH: process.env.PATH,
            SystemRoot: process.env.SystemRoot,
            NODE_OPTIONS: `--import=${pathToFileURL(preload).href}`,
            EBB_OFFLINE: "1",
            EBB_DATA_DIR: cache,
            EBB_GOLDEN_PIN: /^(cache-|help$|version$|validate|conformance-)/.test(name) ? "" : "1",
            NO_COLOR: "1",
            TZ: "UTC",
          },
        });
        if (result.error) throw result.error;
        if (result.signal) throw new Error(`${name} exited on signal ${result.signal}`);
        const normalize = (text: string) => {
          let output = text;
          for (const [path, stable] of paths) {
            output = output.replaceAll(JSON.stringify(path).slice(1, -1), stable).replaceAll(path, stable);
          }
          return name === "version" || name === "mcp-self-test"
            ? output.replace(`ebb ${packageVersion}`, "ebb <package-version>")
            : output;
        };
        const actual = `${JSON.stringify({ exit: result.status, stdout: normalize(result.stdout), stderr: normalize(result.stderr) }, null, 2)}\n`;
        const file = join(directory, `${name}.${json ? "json" : "text"}.golden.json`);
        if (checkOutput) {
          checkOutput({ name, command: args[0], exit: result.status, stdout: result.stdout, stderr: result.stderr });
        } else if (refresh) {
          writeFileSync(file, actual);
        } else if (readFileSync(file, "utf8") !== actual) {
          throw new Error(`${file} differs:\n${actual}`);
        }
        rmSync(cache, { recursive: true, force: true });
      }
    }
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  const [argument, bin] = process.argv.slice(2);
  cliGoldens(argument === "--write" ? bin : argument, argument === "--write");
}
