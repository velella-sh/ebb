// Scan archived public source without executing it or allowing network access.
import { spawnSync } from "node:child_process";
import {
  appendFileSync,
  closeSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  openSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { dockerBases } from "../../.github/action-canary/docker-bases.ts";
import { capture, check, run, sha256, succeeds } from "../process/exec.ts";
import { normalize, sortKeys } from "./normalize-cyclonedx.ts";

const [pinsPath, toolArgument, day, output, fixtureDirectory] = process.argv.slice(2);
check(
  pinsPath && toolArgument && day && output,
  "Usage: run.ts <repos.json> <tool directory> <scan day> <output> [fixture directory]",
);
const toolDirectory = resolve(toolArgument);
const lockPath = process.env.EBB_REPO_SCAN_LOCK || fileURLToPath(new URL("./syft.lock.json", import.meta.url));
function usage(message: string): never {
  console.error(message);
  process.exit(2);
}
if (!/^\d{4}-\d{2}-\d{2}$/u.test(day)) usage("Use a YYYY-MM-DD scan day.");

interface Pin {
  repository: string;
  sha: string;
  manifestType: string;
}
const pins: Pin[] = JSON.parse(readFileSync(pinsPath, "utf8"));
const valid =
  Array.isArray(pins) &&
  pins.length > 0 &&
  pins.every(
    (pin) =>
      /^[\w.-]+\/[\w.-]+$/u.test(pin.repository) &&
      /^[0-9a-f]{40}$/u.test(pin.sha) &&
      ["npm", "pypi", "go", "jvm", "docker"].includes(pin.manifestType),
  ) &&
  new Set(pins.map((pin) => pin.repository)).size === pins.length;
if (!valid) usage("The repository list must have unique owner/name pairs and exact commit pins.");

const networkless =
  process.platform === "darwin"
    ? ["sandbox-exec", "-p", "(version 1)(allow default)(deny network*)"]
    : succeeds("unshare", ["--net", "true"])
      ? ["unshare", "--net"]
      : [
          "sudo",
          "-n",
          "unshare",
          "--net",
          "--setuid",
          String(process.getuid!()),
          "--setgid",
          String(process.getgid!()),
        ];
const stage = mkdtempSync(join(tmpdir(), "ebb-repo-scan-"));
try {
  const environment = [
    `PATH=${process.env.PATH}`,
    `HOME=${stage}`,
    "TZ=UTC",
    `EBB_DATA_DIR=${toolDirectory}/cache`,
    "EBB_OFFLINE=1",
    "SYFT_CHECK_FOR_APP_UPDATE=false",
    "SYFT_GOLANG_USE_PACKAGES_LIB=false",
    "SYFT_JAVA_USE_NETWORK=false",
    "SYFT_JAVA_USE_MAVEN_LOCAL_REPOSITORY=false",
    "SYFT_GOLANG_SEARCH_LOCAL_MOD_CACHE_LICENSES=false",
    "SYFT_GOLANG_SEARCH_REMOTE_LICENSES=false",
    "SYFT_JAVASCRIPT_SEARCH_REMOTE_LICENSES=false",
    "SYFT_JAVASCRIPT_INCLUDE_DEV_DEPENDENCIES=true",
    "SYFT_PYTHON_SEARCH_REMOTE_LICENSES=false",
  ];
  const offline = (args: string[]): [string, string[]] => [
    networkless[0]!,
    [...networkless.slice(1), "env", "-i", ...environment, ...args],
  ];
  run(...offline(["true"]));
  const ebb = join(toolDirectory, "node_modules/.bin/ebb");
  let scan = [ebb];
  if (!fixtureDirectory) {
    const version: string = JSON.parse(readFileSync(lockPath, "utf8")).dataVersion;
    const pinData = fileURLToPath(new URL("./pin-data.ts", import.meta.url));
    scan = ["env", `EBB_SCAN_DATA_VERSION=${version}`, "node", "--experimental-strip-types", "--import", pinData, ebb];
    const status = JSON.parse(capture(...offline([...scan, "data-status", "--json"])));
    check(status.source === "pinned" && status.version === version, "The pinned signed data is not active.");
  }
  mkdirSync(output, { recursive: true });
  if (existsSync(join(output, "results.jsonl"))) usage("Use an empty report output directory.");

  const results = join(stage, "results.jsonl");
  writeFileSync(results, "");
  const order = (pin: Pin) => `${pin.manifestType}\0${pin.repository}`;
  for (const pin of [...pins].sort((a, b) => (order(a) < order(b) ? -1 : 1))) {
    const { repository, sha, manifestType } = pin;
    console.error(`Scanning ${repository} at ${sha}`);
    let source: string;
    if (fixtureDirectory) {
      source = realpathSync(join(fixtureDirectory, repository));
    } else {
      const checkout = join(stage, "source");
      const git = join(stage, "git");
      mkdirSync(checkout);
      mkdirSync(git);
      run("git", ["-C", git, "init", "--quiet"]);
      run("git", [
        "-c",
        "protocol.file.allow=never",
        "-c",
        "core.hooksPath=/dev/null",
        "-C",
        git,
        "fetch",
        "--quiet",
        "--depth=1",
        "--no-tags",
        `https://github.com/${repository}.git`,
        sha,
      ]);
      check(capture("git", ["-C", git, "rev-parse", "FETCH_HEAD"]) === sha, "Fetched the wrong commit.");
      const tar = join(stage, "source.tar");
      run("git", ["-C", git, "archive", "--output", tar, sha]);
      run("tar", ["-xf", tar, "-C", checkout]);
      rmSync(tar);
      source = realpathSync(checkout);
    }
    const original = capture(
      ...offline([
        `${toolDirectory}/syft`,
        `dir:${source}`,
        "--quiet",
        "--parallelism",
        "2",
        "--source-name",
        repository,
        "--source-version",
        sha,
        "-o",
        "cyclonedx-json",
      ]),
    );
    const sbom = JSON.parse(original);
    if (manifestType === "docker") {
      sbom.components = [...(sbom.components ?? []), ...dockerBases(readFileSync(join(source, "Dockerfile"), "utf8"))];
    }
    const normalized = normalize(sbom, sha);
    const sbomPath = join(stage, "sbom.json");
    writeFileSync(sbomPath, `${JSON.stringify(normalized, null, 2)}\n`);
    const report = join(stage, "ebb.json");
    const file = openSync(report, "w");
    const [command, args] = offline([...scan, "check-all", sbomPath, "--json", "--as-of", day]);
    const { status, error } = spawnSync(command, args, { stdio: ["ignore", file, "inherit"] });
    closeSync(file);
    if (error) throw error;
    const answer = JSON.parse(readFileSync(report, "utf8"));
    check(answer && "results" in answer && "summary" in answer, `Ebb returned no report for ${repository}.`);
    const components = (normalized.components ?? [])
      .filter((component: any) => typeof component.purl === "string")
      .map(({ purl, version, properties }: any) => ({
        purl,
        version: version ?? null,
        locations: [
          ...new Set((properties ?? []).filter((p: any) => p.name?.includes(":location:")).map((p: any) => p.value)),
        ].sort(),
      }));
    const row = { pin, sbomSha256: sha256(sbomPath), exitCode: status ?? 1, ebb: answer, components };
    appendFileSync(results, `${JSON.stringify(sortKeys(row))}\n`);
    if (!fixtureDirectory) {
      rmSync(join(stage, "source"), { recursive: true, force: true });
      rmSync(join(stage, "git"), { recursive: true, force: true });
    }
  }
  renameSync(results, join(output, "results.jsonl"));
} finally {
  rmSync(stage, { recursive: true, force: true });
}
