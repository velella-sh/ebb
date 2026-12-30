// Usage: node dist/tools/tree-accuracy/harness.js run [--sample N] | report
// `run` installs real packages with scripts disabled, so use it only on a disposable runner.
import { execFile } from "node:child_process";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseArgs, promisify } from "node:util";
import { type DependencyGraph, openDependencyGraph } from "../../src/dependency-graph.js";
import { dependencyPurl, resolveTreeAtDate, type TreeAtDateNode } from "../../src/dependency-tree.js";
import { parsePurl } from "../../src/purl.js";
import {
  cargoResolution,
  client,
  packages,
  type PackageRecord,
  readCohort,
  record,
} from "../importers/registry-crawl.js";
import { capture, isMain } from "../process/exec.js";
import { buildDependencyGraph } from "../release/build-dependency-graph.js";
import { type CrawlRegistry, CRAWL_USER_AGENT } from "../top-packages/sources.js";
import {
  registries,
  renderPage,
  type RootEvidence,
  summarize,
  type TreeRegistry,
  type Measurement,
} from "./compare.js";

const EVIDENCE = "metrics/tree-accuracy/evidence.json";
const REPORT = "metrics/tree-accuracy/report.json";
const PAGE = "docs/tree-accuracy.md";
const CARGO_TARGET = "x86_64-unknown-linux-gnu";
const exec = promisify(execFile);
const command = async (file: string, args: string[], cwd: string) =>
  (await exec(file, args, { cwd, timeout: 600_000, maxBuffer: 64 * 1024 * 1024 })).stdout;

/** Installed `name@version` entries and the dependency edges between them. */
type Real = { real: string[]; edges: [parent: string, child: string][]; environment?: Record<string, string> };

async function npmInstall(name: string, asOf: string, cwd: string): Promise<Real> {
  await writeFile(join(cwd, "package.json"), "{}\n");
  await command(
    "npm",
    ["install", name, "--ignore-scripts", "--no-audit", "--no-fund", `--before=${asOf}T23:59:59.999Z`]
      // The same platform on every host, so optional native packages do not vary.
      .concat(["--os=linux", "--cpu=x64", "--libc=glibc"]),
    cwd,
  );
  const lock = JSON.parse(await readFile(join(cwd, "node_modules/.package-lock.json"), "utf8")) as {
    packages: Record<string, NpmEntry>;
  };
  return npmTree(lock.packages);
}

type NpmEntry = {
  name?: string;
  version: string;
  dependencies?: Record<string, string>;
  optionalDependencies?: Record<string, string>;
  peerDependencies?: Record<string, string>;
};

/** Entries and edges of an installed `node_modules`, following Node's own lookup up the directories. */
export function npmTree(installed: Record<string, NpmEntry>): Real {
  const id = (path: string) =>
    `${installed[path]!.name ?? path.slice(path.lastIndexOf("node_modules/") + 13)}@${installed[path]!.version}`;
  const edges: Real["edges"] = [];
  for (const [path, entry] of Object.entries(installed)) {
    const names = { ...entry.dependencies, ...entry.optionalDependencies, ...entry.peerDependencies };
    for (const name of Object.keys(names)) {
      for (let base = path; ; base = base.slice(0, Math.max(0, base.lastIndexOf("/node_modules/")))) {
        const found = `${base && `${base}/`}node_modules/${name}`;
        if (installed[found]) {
          edges.push([id(path), id(found)]);
          break;
        }
        if (!base) break;
      }
    }
  }
  return { real: Object.keys(installed).map(id), edges };
}

async function pipInstall(name: string, asOf: string, cwd: string): Promise<Real> {
  const next = new Date(Date.parse(`${asOf}T00:00:00Z`) + 86_400_000).toISOString();
  await command(
    "python3",
    ["-m", "pip", "install", "--dry-run", "--ignore-installed", "--only-binary=:all:", "--quiet"].concat([
      `--uploaded-prior-to=${next}`,
      "--report",
      "report.json",
      name,
    ]),
    cwd,
  );
  const report = JSON.parse(await readFile(join(cwd, "report.json"), "utf8")) as {
    environment: Record<string, string>;
    install: { metadata: { name: string; version: string; requires_dist?: string[] } }[];
  };
  const byName = new Map(
    report.install.map(({ metadata }) => [pypiName(metadata.name), `${pypiName(metadata.name)}@${metadata.version}`]),
  );
  return {
    real: [...byName.values()],
    edges: report.install.flatMap(({ metadata }) =>
      (metadata.requires_dist ?? []).flatMap((requirement): Real["edges"] => {
        const child = byName.get(pypiName(/^[\w.-]*/u.exec(requirement)![0]));
        return child ? [[byName.get(pypiName(metadata.name))!, child]] : [];
      }),
    ),
    environment: report.environment,
  };
}

const pypiName = (name: string) => name.toLowerCase().replace(/[-_.]+/gu, "-");

async function cargoInstall(name: string, asOf: string, cwd: string): Promise<Real> {
  const toolchain = `+${process.env.EBB_CARGO_NIGHTLY ?? "nightly"}`;
  await mkdir(join(cwd, "src"));
  await writeFile(join(cwd, "src/lib.rs"), "");
  await writeFile(
    join(cwd, "Cargo.toml"),
    `[package]\nname = "tree-accuracy-root"\nversion = "0.0.0"\nedition = "2021"\n\n[dependencies]\n"${name}" = "*"\n`,
  );
  await command(
    "cargo",
    [toolchain, "-Zunstable-options", "generate-lockfile", "--publish-time", `${asOf}T23:59:59Z`],
    cwd,
  );
  const tree = await command(
    "cargo",
    [toolchain, "tree", "--edges", "normal", "--target", CARGO_TARGET, "--prefix", "depth", "--format", " {p}"],
    cwd,
  );
  return cargoTree(tree);
}

/** Entries and edges of `cargo tree --prefix depth`, without the wrapper crate at depth zero. */
export function cargoTree(output: string): Real {
  const stack: string[] = [];
  const real = new Set<string>();
  const edges: Real["edges"] = [];
  for (const line of output.split("\n")) {
    const found = /^(\d+) (\S+) v(\S+)/u.exec(line);
    if (!found || found[1] === "0") continue;
    const depth = Number(found[1]);
    const entry = `${found[2]}@${found[3]}`;
    real.add(entry);
    if (depth > 1) edges.push([stack[depth - 1]!, entry]);
    stack[depth] = entry;
  }
  return { real: [...real], edges };
}

const installers = { npm: npmInstall, pypi: pipInstall, cargo: cargoInstall };

type IndexLine = {
  vers: string;
  yanked: boolean;
  pubtime?: string;
  features: Record<string, string[]>;
  features2?: Record<string, string[]>;
  deps: {
    name: string;
    package?: string;
    req: string;
    features: string[];
    optional: boolean;
    default_features: boolean;
    target: string | null;
    kind?: string | null;
  }[];
};

/** A crates.io record from the sparse index, mapped like the crawl maps the database dump. */
export function cargoRecord(name: string, checked: string, index: string): PackageRecord {
  const lines = index
    .split("\n")
    .filter(Boolean)
    .map((line) => JSON.parse(line) as IndexLine);
  const releases = lines.map(({ vers, pubtime, yanked }) => ({ version: vers, date: pubtime ?? null, yanked }));
  return {
    ...record("crates", name, checked, releases, () => ({})),
    resolution: Object.fromEntries(
      lines
        .filter(({ yanked }) => !yanked)
        .map((line) => [
          line.vers,
          cargoResolution(
            { ...line.features, ...line.features2 },
            line.deps
              .filter((dependency) => (dependency.kind ?? "normal") === "normal")
              .map((dependency) => ({
                name: dependency.package ?? dependency.name,
                range: dependency.req,
                activationName: dependency.name,
                optional: dependency.optional,
                target: Boolean(dependency.target),
                defaultFeatures: dependency.default_features,
                features: dependency.features,
              })),
          ),
        ]),
    ),
  };
}

const indexPath = (name: string) => {
  const lower = name.toLowerCase();
  if (lower.length <= 2) return `${lower.length}/${lower}`;
  if (lower.length === 3) return `3/${lower[0]}/${lower}`;
  return `${lower.slice(0, 2)}/${lower.slice(2, 4)}/${lower}`;
};

async function cratesPackage(name: string, checked: string) {
  const response = await fetch(`https://index.crates.io/${indexPath(name)}`, {
    headers: { "user-agent": CRAWL_USER_AGENT },
    signal: AbortSignal.timeout(60_000),
  });
  if (response.status === 404) return { name, checked, missing: true } as PackageRecord;
  if (!response.ok) throw new Error(`crates.io index ${name}: HTTP ${response.status}`);
  return cargoRecord(name, checked, await response.text());
}

/** The release graph of one registry, read from the registry as the resolver asks for packages. */
function liveGraph(registry: TreeRegistry, checked: string): DependencyGraph {
  const crawlName: CrawlRegistry = registry === "cargo" ? "crates" : registry;
  const get = registry === "cargo" ? undefined : client(registry, {});
  const cache = new Map<string, ReturnType<NonNullable<DependencyGraph["releases"]>>>();
  async function read(purl: string) {
    const { namespace, name } = parsePurl(purl);
    const full = namespace ? `${namespace}/${name}` : name;
    const found = get
      ? await packages[registry as "npm" | "pypi"](get, full, checked)
      : await cratesPackage(full, checked);
    async function* one() {
      yield { registry: crawlName, record: found };
    }
    const { bytes } = await buildDependencyGraph(one(), undefined, true);
    const graph = await openDependencyGraph({
      size: bytes.length,
      read: async (offset, length) => bytes.subarray(offset, offset + length),
    });
    return graph.releases!(purl);
  }
  return {
    lookup: async () => null,
    releases(purl) {
      let found = cache.get(purl);
      if (!found) {
        found = read(purl);
        cache.set(purl, found);
      }
      return found;
    },
  };
}

function flatten(node: TreeAtDateNode, into: Set<string>) {
  const { namespace, name } = parsePurl(node.purl);
  into.add(`${namespace ? `${namespace}/${name}` : name}@${node.version}`);
  for (const child of node.dependencies) flatten(child, into);
  return into;
}

export async function compareRoot(
  registry: TreeRegistry,
  name: string,
  asOf: string,
  graph: DependencyGraph,
  resolve = resolveTreeAtDate,
): Promise<RootEvidence & { environment?: Record<string, string> }> {
  const cwd = await mkdtemp(join(tmpdir(), "ebb-tree-"));
  const result: RootEvidence = { registry, name, real: null, ours: [], issues: [] };
  try {
    const { real, edges, environment } = await installers[registry](name, asOf, cwd);
    result.real = real.sort();
    const tree = await resolve(graph, dependencyPurl(registry, name)!, {
      asOf,
      ...(environment && { pythonEnvironment: environment }),
    });
    if (tree.root) result.ours = [...flatten(tree.root, new Set())];
    const issues = new Set(
      tree.issues.map(({ reason, requirement }) =>
        JSON.stringify([reason, /^\s*([^\s[(<>=!~;]*)/u.exec(requirement)![1]!]),
      ),
    );
    result.ours = [result.ours[0]!, ...result.ours.slice(1).sort()].filter(Boolean);
    // Only omissions that name a package the tree lacks can explain a difference.
    const missing = new Set(
      real.filter((entry) => !result.ours.includes(entry)).map((entry) => entry.slice(0, entry.lastIndexOf("@"))),
    );
    result.issues = [...issues]
      .sort()
      .map((issue) => JSON.parse(issue) as [string, string])
      .map(([reason, dep]): [string, string] => [reason, registry === "pypi" ? pypiName(dep) : dep])
      .filter(([, dep]) => missing.has(dep));
    const absent = new Set(real.filter((entry) => !result.ours.includes(entry)));
    const parents: Record<string, Set<string>> = {};
    for (const [parent, child] of edges) if (absent.has(child)) (parents[child] ??= new Set()).add(parent);
    result.parents = Object.fromEntries(
      Object.entries(parents)
        .sort(([a], [b]) => (a < b ? -1 : 1))
        .map(([child, found]) => [child, [...found].sort()]),
    );
    return { ...result, ...(environment && { environment }) };
  } catch (error) {
    // The installer's own error line names the failure without the temporary paths.
    const { stderr, message } = error as Error & { stderr?: string };
    const lines = (stderr || message).trim().split("\n");
    const named = lines.find((line) => /^(npm error code|ERROR:|error)/u.test(line)) ?? lines.at(-1)!;
    return { ...result, error: named.replaceAll(cwd, ".").slice(0, 200) };
  } finally {
    await rm(cwd, { recursive: true, force: true });
  }
}

/** Every `total / size` th name, so the sample spans the whole ranking and is the same on every run. */
export function sample(cohort: readonly string[], size: number) {
  const step = Math.max(1, Math.floor(cohort.length / size));
  return cohort.filter((_, index) => index % step === 0).slice(0, size);
}

async function writeReport(evidence: Measurement) {
  const report = summarize(evidence);
  await writeFile(REPORT, `${JSON.stringify(report, null, 2)}\n`);
  await writeFile(PAGE, renderPage(report));
}

async function run(size: number) {
  // Yesterday is complete on every registry, unlike today.
  const asOf = new Date(Date.now() - 86_400_000).toISOString().slice(0, 10);
  const measuredAt = new Date().toISOString().replace(/\.\d+Z$/u, "Z");
  const cohort = await readCohort();
  const roots: RootEvidence[] = [];
  let python: Record<string, string> = {};
  for (const registry of registries) {
    const graph = liveGraph(registry, measuredAt);
    for (const name of sample(cohort[registry === "cargo" ? "crates" : registry], size)) {
      const { environment, ...root } = await compareRoot(registry, name, asOf, graph);
      if (environment) python = environment;
      roots.push(root);
      console.log(`${registry} ${name}: ${root.error ?? `${root.real!.length} real, ${root.ours.length} resolved`}`);
    }
  }
  const evidence = {
    schemaVersion: "ebb.tree-accuracy-evidence.v1",
    measuredAt,
    // A pull request run checks out a merge commit that no branch keeps.
    commit: process.env.EBB_COMMIT || capture("git", ["rev-parse", "HEAD"]),
    asOf,
    environment: {
      platform: `${process.platform}-${process.arch}`,
      node: process.version,
      npm: capture("npm", ["--version"]),
      pip: capture("python3", ["-m", "pip", "--version"]).split(" ")[1]!,
      python: python.python_full_version ?? "",
      cargo: capture("cargo", [`+${process.env.EBB_CARGO_NIGHTLY ?? "nightly"}`, "--version"]),
    },
    roots,
  };
  await mkdir("metrics/tree-accuracy", { recursive: true });
  await writeFile(EVIDENCE, `${JSON.stringify(evidence)}\n`);
  await writeReport(evidence);
}

if (isMain(import.meta.url)) {
  const { values, positionals } = parseArgs({
    options: { sample: { type: "string", default: "100" } },
    allowPositionals: true,
  });
  if (positionals[0] === "run") await run(Number(values.sample));
  else if (positionals[0] === "report") await writeReport(JSON.parse(await readFile(EVIDENCE, "utf8")));
  else throw new Error("Usage: harness.js run [--sample N] | report");
}
