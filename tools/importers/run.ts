// Prints draft lifecycle rules or a draft compatibility table. Importers never write the registry.
//
//   node dist/tools/importers/run.js --list
//   node dist/tools/importers/run.js <importer-id> [--out drafts.json] [--now YYYY-MM-DD]
//                                    [--record responses.json | --replay responses.json]
//   node dist/tools/importers/run.js go-2 --go-selection tools/importers/selection/go-top.json
// PyPI importers also accept --pypi-selection FILE and --pypi-cache DIRECTORY.
//
// This is maintainer tooling and scheduled CI. Scans never use importers or the network.

import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { join } from "node:path";
import { glob, readFile, rename, writeFile } from "node:fs/promises";
import { measureHttpRun } from "./kit/metrics.js";
import { httpTransport, liveContext, type ResponseReceipt } from "./kit/http.js";
import { countingContext, type RequestCounter, summarize, writeSummary } from "./kit/summary.js";
import { pathToFileURL } from "node:url";

import { REGISTRY_V2_SCHEMA_VERSION, isIsoDate, registryV2Issues, validateRegistryV2 } from "../../src/registry.js";
import type { RegistryV2Rule } from "../../src/registry.js";
import { canonicalIdentityRule, canonicalRule, isoDate } from "./canonical.js";
import { readRecording, recordingContext, redactCredentials, replayContext, writeRecording } from "./recording.js";
import { ImporterError, DRAFT_REVIEWER } from "./types.js";
import type {
  CompatibilityImporter,
  CompatibilityImporterOutput,
  DraftRegistry,
  Importer,
  ImporterContext,
  ImageVariantsImporter,
  ImageVariantsImporterOutput,
  RegisteredImporter,
} from "./types.js";

export { ImporterError };

const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

/**
 * Runs one importer and returns reviewable drafts. The runner owns provenance: it stamps each rule
 * with the run date, this importer's id, and an origin marker required by the rule schema, so an importer cannot
 * present its output as reviewed. It also stamps every source's `accessedAt` with the run date, so
 * a draft always carries the day its evidence was retrieved.
 */
export async function runImporter(importer: Importer, context: ImporterContext): Promise<DraftRegistry> {
  const name = `Importer "${importer.id}"`;
  if (!SLUG.test(importer.id)) throw new ImporterError(`${name}: id must use lowercase letters, numbers, and hyphens.`);
  if (!SLUG.test(importer.ecosystem)) throw new ImporterError(`${name}: ecosystem must be a lowercase slug.`);

  const output = await importer.import(context);
  if (
    !Array.isArray(output.rules) ||
    !Array.isArray(output.notes) ||
    !output.notes.every((note) => typeof note === "string" && note.trim())
  ) {
    throw new ImporterError(`${name}: must return rules and notes (a list of non-empty strings).`);
  }

  const observedAt = isoDate(context.now);
  const rules = output.rules.map((draft) => {
    if ("provenance" in draft)
      throw new ImporterError(`${name}: draft rules must not set provenance; the runner stamps it.`);
    return canonicalRule({
      ...canonicalIdentityRule(draft),
      sources: draft.sources.map((source) => ({ ...source, accessedAt: observedAt })),
      provenance: {
        observedAt,
        reviewedAt: observedAt,
        reviewer: DRAFT_REVIEWER,
        reviewers: [DRAFT_REVIEWER],
        method: importer.provenanceMethod ?? "imported",
        importer: importer.id,
      },
    }) as unknown as RegistryV2Rule;
  });
  rules.sort((left, right) => left.id.localeCompare(right.id));

  const issues = registryV2Issues({
    schemaVersion: REGISTRY_V2_SCHEMA_VERSION,
    ecosystem: importer.ecosystem,
    rules,
    ...(output.supportContext !== undefined && { supportContext: output.supportContext }),
  });
  if (issues.length > 0) {
    throw new ImporterError(
      `${name} produced invalid draft rules:\n${issues
        .slice(0, 20)
        .map((issue) => `- ${issue}`)
        .join("\n")}`,
    );
  }
  return {
    importer: importer.id,
    ecosystem: importer.ecosystem,
    observedAt,
    rules,
    notes: output.notes,
    ...(output.sourceRows !== undefined && { sourceRows: output.sourceRows }),
    ...(output.supportContext !== undefined && { supportContext: output.supportContext }),
    ...(output.observedPurls !== undefined && { observedPurls: output.observedPurls }),
    ...(output.dependencyParents !== undefined && { dependencyParents: output.dependencyParents }),
    ...(output.declarationEntries !== undefined && { declarationEntries: output.declarationEntries }),
    ...(output.declarationsAbsent !== undefined && { declarationsAbsent: output.declarationsAbsent }),
  };
}

export { liveContext };

export interface ExecuteOptions {
  /** Read from the network and save everything read to this file. */
  record?: string;
  /** Read only from this recording; the network is never used. */
  replay?: string;
  /** Optional cross-run cache for compact PyPI Simple responses. */
  pypiCache?: string;
  /** Save a fingerprint of all source responses without saving their bodies. */
  sourceHash?: string;
  /** Save only successful claim and successor responses for the produced drafts. */
  evidenceOut?: string;
  checkpoint?: { directory: string; key: string; cap: number };
  requestSpacingMs?: number;
  requestCap?: number;
  onRequest?: (() => void) | undefined;
  onResponse?: ((receipt: ResponseReceipt) => void) | undefined;
  deferredEvidence?: boolean;
  /** Counts requests and response bytes read by the importer; bodies are not kept. */
  counter?: RequestCounter;
  /** Run date (YYYY-MM-DD). Defaults to today, or to the recording's date when replaying. */
  now?: string;
}

/** Runs an importer live, while recording, or from a recording. */
export function execute(importer: Importer, options?: ExecuteOptions): Promise<DraftRegistry>;
export function execute(
  importer: CompatibilityImporter,
  options?: ExecuteOptions,
): Promise<CompatibilityImporterOutput>;
export function execute(
  importer: ImageVariantsImporter,
  options?: ExecuteOptions,
): Promise<ImageVariantsImporterOutput>;
export function execute(
  importer: RegisteredImporter,
  options?: ExecuteOptions,
): Promise<DraftRegistry | CompatibilityImporterOutput | ImageVariantsImporterOutput>;
export async function execute(
  importer: RegisteredImporter,
  options: ExecuteOptions = {},
): Promise<DraftRegistry | CompatibilityImporterOutput | ImageVariantsImporterOutput> {
  const dispatch = (raw: ImporterContext) => {
    const context = options.counter ? countingContext(raw, options.counter).context : raw;
    return "format" in importer ? importer.import(context) : runImporter(importer, context);
  };
  const run = async (context: ImporterContext) => {
    if (!options.sourceHash) return dispatch(context);
    const responses: string[] = [];
    const result = await dispatch({
      ...context,
      async fetchText(url, fetchOptions) {
        const text = await context.fetchText(url, fetchOptions);
        const hash = createHash("sha256")
          .update(JSON.stringify([url, fetchOptions?.body, text]))
          .digest("hex");
        responses.push(hash);
        return text;
      },
    });
    const digest = createHash("sha256").update(responses.sort().join("\n")).digest("hex");
    await writeFile(options.sourceHash, `${digest}\n`);
    return result;
  };
  if (options.record && options.replay) throw new ImporterError("Use either --record or --replay, not both.");
  if (options.now !== undefined && !isIsoDate(options.now))
    throw new ImporterError("--now must be a date (YYYY-MM-DD).");
  const now = options.now ? new Date(`${options.now}T12:00:00Z`) : undefined;

  if (options.replay) {
    const recording = await readRecording(options.replay);
    if (recording.importer !== importer.id)
      throw new ImporterError(`Recording is for "${recording.importer}", not "${importer.id}".`);
    const replay = replayContext(recording, now);
    const drafts = await run(replay);
    const unused = replay.unused();
    if (unused.length > 0) {
      throw new ImporterError(
        `Recording has responses the importer no longer reads: ${unused.map((response) => response.url).join(", ")}. Record it again.`,
      );
    }
    return drafts;
  }
  const githubToken = [
    "declared",
    "actions-archived",
    "rubygems-archived",
    "swiftpm-archived",
    "container-tags",
    "runner-images",
    "terraform-1",
  ].includes(importer.id)
    ? (process.env.GH_TOKEN ?? process.env.GITHUB_TOKEN)
    : undefined;
  const pypi = importer.id === "pypi-status" || importer.id === "pypi-inactive" || importer.id === "pypi-yanked";
  const transport = httpTransport({
    ...(options.requestCap !== undefined && { cap: options.requestCap }),
    spacing: (host) => {
      if (pypi && host === "pypi.org") return 250;
      if (importer.id === "rust-2" && host !== "crates.io") return 0;
      return options.requestSpacingMs ?? 0;
    },
    onRequest: options.onRequest,
    record: options.onResponse,
  });
  let live = liveContext(now, undefined, githubToken, transport);
  if (pypi) {
    const { pypiHttpContext } = await import("./pypi-http.js");
    live = pypiHttpContext(live, options.pypiCache, undefined, undefined, !!options.evidenceOut, transport);
  }
  if (options.checkpoint) {
    const { scanCheckpoint } = await import("./kit/checkpoint.js");
    const { directory, key, cap } = options.checkpoint;
    live = await scanCheckpoint(live, directory, key, cap);
  }
  if (options.evidenceOut && options.deferredEvidence && options.checkpoint && !options.record) {
    const reads = new Map<string, Parameters<ImporterContext["fetchText"]>[1]>();
    const result = await run({
      ...live,
      async fetchText(url, fetchOptions) {
        const body = await live.fetchText(url, fetchOptions);
        const { refresh: _refresh, ...request } = fetchOptions ?? {};
        reads.set(url, fetchOptions === undefined ? undefined : request);
        return body;
      },
    });
    const recorder = recordingContext(live);
    if ("rules" in result) {
      const [{ recordsClaim }, { recordsSuccessor }] = await Promise.all([
        import("../rule-checks/machine/claim.js"),
        import("../rule-checks/machine/successor.js"),
      ]);
      for (const [url, fetchOptions] of reads) {
        if (result.rules.some((rule) => recordsClaim(rule, url) || recordsSuccessor(rule, url)))
          await recorder.context.fetchText(url, fetchOptions);
      }
    }
    await writeRecording(
      options.evidenceOut,
      recorder.recording(importer.id),
      importer.id === "dotnet-2" || importer.id === "nuget-version-history",
    );
    return result;
  }
  if (options.record || options.evidenceOut) {
    const recorder = recordingContext(live);
    try {
      const result = await run(recorder.context);
      if (options.evidenceOut && "rules" in result) {
        const { recordsClaim } = await import("../rule-checks/machine/claim.js");
        const { recordsSuccessor } = await import("../rule-checks/machine/successor.js");
        const recorded = recorder.recording(importer.id);
        const responses = recorded.responses.filter(
          ({ url, body }) =>
            body !== undefined && result.rules.some((rule) => recordsClaim(rule, url) || recordsSuccessor(rule, url)),
        );
        await writeRecording(options.evidenceOut, { ...recorded, responses });
      }
      return result;
    } finally {
      if (options.record) await writeRecording(options.record, recorder.recording(importer.id));
    }
  }
  return run(live);
}

async function registeredImporters(): Promise<readonly RegisteredImporter[]> {
  return (await import("./index.js")).importers;
}

export async function main(argv: string[]): Promise<number> {
  const values = new Map<string, string>();
  const flags = new Set<string>();
  let id: string | undefined;
  for (let index = 0; index < argv.length; index++) {
    const argument = argv[index]!;
    if (
      argument === "--gap-candidates" ||
      argument === "--list" ||
      argument === "--full-packagist" ||
      argument === "--go-closure"
    )
      flags.add(argument);
    else if (argument.startsWith("--"))
      values.set(
        argument,
        argv[++index] ??
          (() => {
            throw new ImporterError(`${argument} needs a value.`);
          })(),
      );
    else if (id === undefined) id = argument;
    else throw new ImporterError(`Unexpected argument "${argument}".`);
  }

  const importers = await registeredImporters();
  if (flags.has("--list")) {
    process.stdout.write(
      importers.length === 0
        ? "No importers are registered yet.\n"
        : `${importers.map((importer) => `${importer.id}\t${importer.ecosystem}\t${importer.description}`).join("\n")}\n`,
    );
    return 0;
  }
  if (!id)
    throw new ImporterError(
      "Usage: run <importer-id> [--out FILE] [--now DATE] [--record FILE | --replay FILE], or run --list",
    );
  let importer = importers.find((candidate) => candidate.id === id);
  if (!importer)
    throw new ImporterError(
      `Unknown importer "${id}". Known: ${importers.map((candidate) => candidate.id).join(", ") || "none"}.`,
    );

  const { additionalNames, readCandidates } = await import("../gap-discovery/apply.js");
  const discovered = flags.has("--gap-candidates") ? additionalNames(id, readCandidates()) : [];
  if (discovered.length && id === "github-actions-runtime")
    importer = (await import("./github-actions.js")).githubActions(discovered);
  if (discovered.length && id === "dart-1") importer = (await import("./dart-1.js")).dartPackages(discovered);
  let selectionKey: string | undefined;
  if ((id === "pypi-status" || id === "pypi-inactive") && values.has("--pypi-selection")) {
    const [{ readPypiSelection }, { rankedPypiImporter }] = await Promise.all([
      import("./selection/pypi-top.js"),
      import("./pypi-candidates.js"),
    ]);
    const { packages, sha256 } = await readPypiSelection(values.get("--pypi-selection"));
    selectionKey = sha256;
    importer = await rankedPypiImporter(id, [...packages.map(({ name }) => name), ...discovered]);
  }
  const pythonCompatibilitySelectionPath = values.get("--python-compatibility-selection");
  if (pythonCompatibilitySelectionPath) {
    if (id !== "python-compatibility")
      throw new ImporterError("--python-compatibility-selection is only supported by python-compatibility.");
    const [{ readPythonCompatibilitySelection }, { pythonCompatibilityImporter }] = await Promise.all([
      import("./selection/python-compatibility.js"),
      import("./python-compatibility.js"),
    ]);
    const selection = await readPythonCompatibilitySelection(pythonCompatibilitySelectionPath);
    selectionKey = selection.digest;
    importer = pythonCompatibilityImporter(selection);
  }
  const debianSupportDepthSelectionPath = values.get("--debian-support-depth-selection");
  if (debianSupportDepthSelectionPath && id !== "debian-support-depth")
    throw new ImporterError("--debian-support-depth-selection is only supported by debian-support-depth.");
  if (id === "debian-support-depth") {
    const [{ readDebianSupportDepthSelection, DEBIAN_SUPPORT_DEPTH_SELECTION_PATH }, { debianSupportDepthImporter }] =
      await Promise.all([import("./selection/debian-support-depth.js"), import("./debian-support-depth.js")]);
    const selection = await readDebianSupportDepthSelection(
      debianSupportDepthSelectionPath ?? DEBIAN_SUPPORT_DEPTH_SELECTION_PATH,
    );
    selectionKey = selection.digest;
    importer = debianSupportDepthImporter(selection);
  }
  const npmVersionDepthSelectionPath = values.get("--npm-version-depth-selection");
  if (npmVersionDepthSelectionPath && id !== "npm-version-depth")
    throw new ImporterError("--npm-version-depth-selection is only supported by npm-version-depth.");
  if (id === "npm-version-depth") {
    const [{ readNpmVersionDepthSelection, NPM_VERSION_DEPTH_SELECTION_PATH }, { npmVersionDepthImporter }] =
      await Promise.all([import("./selection/npm-version-depth.js"), import("./npm-version-depth.js")]);
    const selection = await readNpmVersionDepthSelection(
      npmVersionDepthSelectionPath ?? NPM_VERSION_DEPTH_SELECTION_PATH,
    );
    selectionKey = selection.digest;
    importer = npmVersionDepthImporter(selection);
  }
  const pypiYankedSelectionPath = values.get("--pypi-yanked-selection");
  if (pypiYankedSelectionPath && id !== "pypi-yanked")
    throw new ImporterError("--pypi-yanked-selection is only supported by pypi-yanked.");
  if (id === "pypi-yanked") {
    const [{ readPypiYankedSelection, PYPI_YANKED_SELECTION_PATH }, { pypiYankedImporter }] = await Promise.all([
      import("./selection/pypi-yanked.js"),
      import("./pypi-yanked.js"),
    ]);
    const selection = await readPypiYankedSelection(pypiYankedSelectionPath ?? PYPI_YANKED_SELECTION_PATH);
    selectionKey = selection.digest;
    importer = pypiYankedImporter(selection);
  }
  const mavenSelection = values.get("--maven-selection");
  if (mavenSelection) {
    if (id !== "java-2") throw new ImporterError("--maven-selection is only supported by java-2.");
    const { MAVEN_CANDIDATES, readMavenSelection } = await import("./maven-candidates.js");
    const { rankedMavenImporter } = await import("./maven-ranked.js");
    const { rows, additional, sha256 } = await readMavenSelection(mavenSelection);
    selectionKey = sha256;
    importer = rankedMavenImporter([
      ...new Set([
        ...MAVEN_CANDIDATES,
        ...discovered,
        ...[...rows, ...additional.rows].map(([, coordinate]) => coordinate),
      ]),
    ]);
  }
  const goSelectionPath = values.get("--go-selection");
  if (goSelectionPath) {
    if (id !== "go-2") throw new ImporterError("--go-selection is only supported by go-2.");
    const { GO_CLOSURE_DEPTH, rankedGoImporter } = await import("./go-ranked.js");
    const depth = flags.has("--go-closure") ? GO_CLOSURE_DEPTH : 0;
    selectionKey = createHash("sha256")
      .update(await readFile(goSelectionPath))
      .update(String(depth))
      .digest("hex");
    importer = await rankedGoImporter(goSelectionPath, depth, discovered);
  }

  const terraformSnapshots = values.get("--terraform-snapshots");
  if (terraformSnapshots) {
    if (id !== "terraform-3") throw new ImporterError("--terraform-snapshots is only supported by terraform-3.");
    const { readProviderSnapshots } = await import("./terraform-schema.js");
    const { terraformSchemaImporter } = await import("./terraform-3.js");
    importer = terraformSchemaImporter(await readProviderSnapshots(terraformSnapshots));
  }

  const nugetSelectionPath = values.get("--nuget-selection");
  if (nugetSelectionPath) {
    if (id !== "dotnet-2") throw new ImporterError("--nuget-selection is only supported by dotnet-2.");
    const { parseNugetSelection } = await import("./selection/nuget-top.js");
    const { nugetDeprecationImporterFor } = await import("./dotnet-2.js");
    const { NUGET_CANDIDATES } = await import("./dotnet-candidates.js");
    const selection = parseNugetSelection(JSON.parse(await readFile(nugetSelectionPath, "utf8")));
    if (selection.packages.length !== selection.requested) {
      throw new ImporterError(`NuGet selection has ${selection.packages.length}/${selection.requested} names.`);
    }
    const { rules } = validateRegistryV2(await readFile("registry/dotnet.json", "utf8"));
    const tracked = rules
      .filter(({ purl, provenance }) => purl.startsWith("pkg:nuget/") && provenance.importer === "dotnet-2")
      .map(({ purl }) => purl.slice("pkg:nuget/".length));
    importer = nugetDeprecationImporterFor(
      selection.packages.map(({ id }) => id),
      [
        `Checked ${selection.packages.length} NuGet registrations from the ${selection.date} pinned selection plus tracked packages and seeds.`,
      ],
      [...NUGET_CANDIDATES, ...tracked],
    );
  }
  if (flags.has("--go-closure") && !goSelectionPath) throw new ImporterError("--go-closure requires --go-selection.");
  if (flags.has("--full-packagist")) {
    if (id !== "php-2") throw new ImporterError("--full-packagist is only supported by php-2.");
    const { packagistWithCandidates } = await import("./php-2.js");
    const { PACKAGIST_DOWNLOAD_FLOOR } = await import("./packagist-list.js");
    selectionKey = String(PACKAGIST_DOWNLOAD_FLOOR);
    importer = packagistWithCandidates(discovered);
  }

  const rustsecDb = values.get("--rustsec-db");
  if (rustsecDb) {
    if (id !== "rust-2") throw new ImporterError("--rustsec-db is only supported by rust-2.");
    const { RUSTSEC_COMMIT, rustSecCandidate } = await import("./rust-candidates.js");
    const { rustUnmaintainedImporter } = await import("./rust-2.js");
    const git = (...args: string[]) => execFileSync("git", ["-C", rustsecDb, ...args], { encoding: "utf8" }).trim();
    if (
      git("rev-parse", "HEAD") !== RUSTSEC_COMMIT ||
      git("status", "--porcelain", "--untracked-files=all", "--", "crates")
    )
      throw new ImporterError("RustSec checkout must match the pinned advisory database.");
    const candidates = [];
    for await (const path of glob("crates/*/RUSTSEC-*.md", { cwd: rustsecDb })) {
      const candidate = rustSecCandidate(await readFile(join(rustsecDb, path), "utf8"));
      if (candidate) candidates.push(candidate);
    }
    selectionKey = RUSTSEC_COMMIT;
    importer = rustUnmaintainedImporter(candidates, discovered);
  }

  const cursorPath = values.get("--nuget-catalog-state");
  let nextNugetState: import("./nuget-catalog.js").NugetCatalogState | undefined;
  if (cursorPath) {
    if (id !== "dotnet-2" || nugetSelectionPath)
      throw new ImporterError("--nuget-catalog-state requires dotnet-2 without --nuget-selection.");
    const { NUGET_BOOTSTRAP_CURSOR, nugetCatalogImporter } = await import("./nuget-catalog.js");
    const state: import("./nuget-catalog.js").NugetCatalogState = await readFile(cursorPath, "utf8").then(
      (body) => JSON.parse(body) as import("./nuget-catalog.js").NugetCatalogState,
      (error: NodeJS.ErrnoException) => {
        if (error.code !== "ENOENT") throw error;
        return { cursor: NUGET_BOOTSTRAP_CURSOR, packages: [] };
      },
    );
    state.packages.push(...discovered);
    selectionKey = createHash("sha256").update(JSON.stringify(state)).digest("hex");
    importer = nugetCatalogImporter(state, (next) => {
      nextNugetState = next;
    });
  }

  const versionHistoryPath = values.get("--nuget-version-history-state");
  let nextNugetVersionHistoryState: import("./nuget-version-history.js").NugetVersionHistoryState | undefined;
  if (versionHistoryPath) {
    if (id !== "nuget-version-history")
      throw new ImporterError("--nuget-version-history-state is only supported by nuget-version-history.");
    const { NUGET_BOOTSTRAP_CURSOR } = await import("./nuget-catalog.js");
    const { nugetVersionHistoryImporter, readNugetVersionHistoryStateText } = await import(
      "./nuget-version-history.js"
    );
    const state: import("./nuget-version-history.js").NugetVersionHistoryState = await readFile(
      versionHistoryPath,
      "utf8",
    ).then(readNugetVersionHistoryStateText, (error: NodeJS.ErrnoException) => {
      if (error.code !== "ENOENT") throw error;
      return { cursor: NUGET_BOOTSTRAP_CURSOR, packages: [], snapshots: [] };
    });
    // The checkpoint belongs to the catalog position, not to the ever-growing snapshot list.
    selectionKey = createHash("sha256").update(`nuget-version-history\n${state.cursor}`).digest("hex");
    importer = nugetVersionHistoryImporter({
      state,
      selected: (next) => {
        nextNugetVersionHistoryState = next;
      },
    });
  }

  const gateWebsite = values.get("--gate-website");
  if (gateWebsite) {
    if (id !== "kubernetes-gates") throw new ImporterError("--gate-website is only supported by kubernetes-gates.");
    if (values.has("--record") || values.has("--replay"))
      throw new ImporterError("Use the Kubernetes gate recorder to capture or replay a website checkout.");
    const { GATE_FOLDER, kubernetesGateImporter, readGateDirectory } = await import("./kubernetes-gates.js");
    const commit = execFileSync("git", ["-C", gateWebsite, "rev-parse", "HEAD"], { encoding: "utf8" }).trim();
    const changes = execFileSync(
      "git",
      ["-C", gateWebsite, "status", "--porcelain", "--untracked-files=all", "--", GATE_FOLDER],
      {
        encoding: "utf8",
      },
    );
    if (changes.trim())
      throw new ImporterError("The Kubernetes gate directory must match its recorded website commit.");
    const committedAt = execFileSync("git", ["-C", gateWebsite, "show", "-s", "--format=%ct", commit], {
      encoding: "utf8",
    });
    const commitDate = isoDate(new Date(Number(committedAt) * 1_000));
    selectionKey = commit;
    importer = kubernetesGateImporter(readGateDirectory(join(gateWebsite, GATE_FOLDER), commit, commitDate));
  }

  if (selectionKey && discovered.length)
    selectionKey = createHash("sha256").update(selectionKey).update(JSON.stringify(discovered)).digest("hex");
  const directory = values.get("--scan-checkpoint");
  if (directory && !selectionKey) throw new ImporterError("--scan-checkpoint requires a ranked selection.");
  const requestSpacingMs = flags.has("--full-packagist")
    ? 200
    : flags.has("--go-closure")
      ? 120
      : cursorPath
        ? 100
        : versionHistoryPath
          ? // NuGet documents no limit for registrations. 40 a second; a 429 still pauses the host.
            25
          : rustsecDb
            ? 1050
            : undefined;
  const counter: RequestCounter = { requests: 0, bytes: 0 };
  const { importerManifest } = await import("./manifest.js");
  const requestCap = importerManifest.find((entry) => entry.id === id)!.requestCap;
  const receiptsPath = values.get("--http-receipts");
  const receipts: ResponseReceipt[] = [];
  const drafts = await measureHttpRun(values.get("--http-metrics"), [id], selectionKey, (onRequest) =>
    execute(importer, {
      onRequest,
      ...(receiptsPath && {
        onResponse: (receipt) => receipts.push({ ...receipt, url: redactCredentials(receipt.url) }),
      }),
      requestCap,
      counter,
      ...(directory && {
        checkpoint: {
          directory,
          key: `v1:${id}:${selectionKey}:${values.has("--evidence-out")}`,
          cap: requestCap,
        },
      }),
      ...(flags.has("--full-packagist") || flags.has("--go-closure") || cursorPath || versionHistoryPath || rustsecDb
        ? { deferredEvidence: true }
        : {}),
      ...(requestSpacingMs === undefined ? {} : { requestSpacingMs }),
      ...(values.has("--evidence-out") ? { evidenceOut: values.get("--evidence-out")! } : {}),
      ...(values.has("--source-hash") ? { sourceHash: values.get("--source-hash")! } : {}),
      ...(values.has("--pypi-cache") ? { pypiCache: values.get("--pypi-cache")! } : {}),
      ...(values.has("--record") ? { record: values.get("--record")! } : {}),
      ...(values.has("--replay") ? { replay: values.get("--replay")! } : {}),
      ...(values.has("--now") ? { now: values.get("--now")! } : {}),
    }),
  ).finally(async () => {
    if (receiptsPath) await writeFile(receiptsPath, receipts.map((receipt) => `${JSON.stringify(receipt)}\n`).join(""));
  });
  const text = `${JSON.stringify(drafts, null, 2)}\n`;
  if (values.has("--out")) await writeFile(values.get("--out")!, text);
  else process.stdout.write(text);
  // Compatibility and image-variant importers produce no draft rules, so they have nothing to summarize.
  if (values.has("--summary") && "rules" in drafts)
    await writeSummary(values.get("--summary")!, summarize(drafts as DraftRegistry, counter));
  if (cursorPath && nextNugetState) {
    const temporary = `${cursorPath}.${process.pid}.tmp`;
    await writeFile(temporary, JSON.stringify(nextNugetState) + "\n");
    await rename(temporary, cursorPath);
  }
  if (versionHistoryPath && nextNugetVersionHistoryState) {
    const temporary = `${versionHistoryPath}.${process.pid}.tmp`;
    await writeFile(temporary, JSON.stringify(nextNugetVersionHistoryState) + "\n");
    await rename(temporary, versionHistoryPath);
  }
  return 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.argv.slice(2)).then(
    (code) => process.exit(code),
    (error: unknown) => {
      const { message } = error as Error;
      process.stderr.write(`${message}\n`);
      // The annotation is all that pipeline repair reads of a failed job.
      if (process.env.GITHUB_ACTIONS)
        process.stdout.write(
          `::error::${message.replaceAll("%", "%25").replaceAll("\r", "%0D").replaceAll("\n", "%0A")}\n`,
        );
      process.exit(1);
    },
  );
}
