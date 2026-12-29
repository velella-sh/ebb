import { loadedRuntimeSupport } from "../data-update/runtime-support.js";
import { EbbError } from "../errors.js";
/**
 * Lazy data loading and preloading for Ebb ecosystems.
 * Supports configurable data loaders for Node, Browser, Edge, and Workers.
 *
 * @module
 */

import { BUNDLED_ECOSYSTEMS } from "./ecosystems.js";
import type { DataLoader } from "./loader.js";
import { validateRegistryV2 } from "./../registry.js";
import type { RegistryV2Rule } from "./../registry.js";
import type { SupportContextData } from "../support-context.js";
import { loadedSupportStatements } from "../support-statement.js";
import { loadedUnmaintained } from "../data-update/unmaintained.js";
import { parsePurl } from "./../purl.js";
import { compileRulesVers } from "./../vers/compile.js";

export { BUNDLED_ECOSYSTEMS };

const GENERIC_NAME_TO_ECOSYSTEM: Record<string, string> = {
  android: "android",
  cpp: "cpp",
  dart: "dart",
  database: "database",
  deno: "deno",
  dotnet: "dotnet",
  elixir: "elixir",
  ghc: "haskell",
  go: "go",
  golang: "go",
  haskell: "haskell",
  helm: "infrastructure",
  ios: "swift",
  java: "java",
  jdk: "java",
  kubernetes: "kubernetes",
  k8s: "kubernetes",
  linux: "infrastructure",
  "linux-cip": "infrastructure",
  minio: "infrastructure",
  "minio-community-binary": "infrastructure",
  node: "nodejs",
  nodejs: "nodejs",
  odoo: "infrastructure",
  "odoo-enterprise": "infrastructure",
  php: "php",
  python: "python",
  r: "infrastructure",
  ruby: "ruby",
  rust: "rust",
  scala: "scala",
  serverless: "serverless",
  shell: "shell",
  swift: "swift",
  terraform: "terraform",
  zig: "infrastructure",
};

/** Map PURL types to the ecosystem(s) that define them. */
const PURL_TYPE_TO_ECOSYSTEMS: Record<string, readonly string[]> = {
  npm: ["npm", "osv"],
  pypi: ["python", "osv"],
  cargo: ["rust", "osv"],
  golang: ["go", "osv"],
  composer: ["php", "osv"],
  gem: ["ruby", "osv"],
  nuget: ["dotnet", "osv"],
  maven: ["java", "scala", "osv"],
  pub: ["dart", "osv"],
  hex: ["elixir", "osv"],
  hackage: ["haskell", "osv"],
  swift: ["swift", "osv"],
  conan: ["cpp", "osv"],
  deno: ["deno", "osv"],
  "github-actions": ["github-actions", "osv"],
  docker: ["container", "ci-images", "osv"],
  oci: ["container", "ci-images", "osv"],
  terraform: ["terraform", "osv"],
  deb: ["distro", "osv"],
  apk: ["distro", "osv"],
  rpm: ["distro", "osv"],
};

/** In-memory cache of loaded and compiled ecosystem rules. */
const loadedRulesByEcosystem = new Map<string, readonly RegistryV2Rule[]>();

/** In-flight load promises to ensure a single async load per ecosystem. */
const inFlightLoads = new Map<string, Promise<readonly RegistryV2Rule[]>>();

/** Support-context claims and fixes parsed with each registry document. */
const loadedSupportContext = new Map<string, SupportContextData>();

let activeDataLoader: DataLoader | undefined;
let nodeLoaderProvider: (() => DataLoader) | undefined;
let loaderVersion = 0;
let activeDataSource: unknown;

function checkActiveDataChanged(current: unknown): void {
  if (activeDataSource !== current) {
    loadedRulesByEcosystem.clear();
    loadedUnmaintained.clear();
    loadedSupportStatements.clear();
    loadedSupportContext.clear();
    inFlightLoads.clear();
    activeDataSource = current;
  }
}

/** Registers a Node dynamic loader provider (used in Node runtime to connect active data). */
export function setNodeLoaderProvider(provider: (() => DataLoader) | undefined): void {
  if (nodeLoaderProvider === provider) return;
  nodeLoaderProvider = provider;
  activeDataLoader = undefined;
  loaderVersion++;
  loadedRulesByEcosystem.clear();
  loadedUnmaintained.clear();
  loadedSupportStatements.clear();
  loadedSupportContext.clear();
  inFlightLoads.clear();
  activeDataSource = undefined;
}

/** Sets the active data loader for this process or runtime. */
export function setDataLoader(loader: DataLoader): void {
  if (activeDataLoader === loader) return;
  activeDataLoader = loader;
  loaderVersion++;
  loadedRulesByEcosystem.clear();
  loadedUnmaintained.clear();
  loadedSupportStatements.clear();
  loadedSupportContext.clear();
  inFlightLoads.clear();
  activeDataSource = undefined;
}

/**
 * Gets the currently active data loader.
 * In browser/worker environments, defaults to the bundled in-memory loader.
 */
export function getDataLoader(): DataLoader {
  if (!activeDataLoader) {
    if (nodeLoaderProvider) {
      activeDataLoader = nodeLoaderProvider();
    } else {
      throw new EbbError(
        "data-unavailable",
        "No DataLoader configured. Call setDataLoader() before querying ecosystem data outside configured entry points.",
      );
    }
  }
  return activeDataLoader;
}

/** Gets the data loader version sequence, incremented on loader changes. */
export function getDataLoaderVersion(): number {
  return loaderVersion;
}

/**
 * Returns which ecosystem(s) likely provide rules for the given PURL or bare product name.
 * If unknown or not a PURL, returns all bundled ecosystems.
 */
export function purlToEcosystems(purlOrName: string): readonly string[] {
  if (!purlOrName.toLowerCase().startsWith("pkg:")) {
    // Bare product name could belong to any ecosystem.
    return BUNDLED_ECOSYSTEMS;
  }
  try {
    const parsed = parsePurl(purlOrName);
    const type = parsed.type.toLowerCase();
    if (type === "generic") {
      const eco = GENERIC_NAME_TO_ECOSYSTEM[parsed.name.toLowerCase()];
      if (eco) return [eco, "osv"];
    }
    const mapped = PURL_TYPE_TO_ECOSYSTEMS[type];
    return mapped ?? BUNDLED_ECOSYSTEMS;
  } catch {
    return BUNDLED_ECOSYSTEMS;
  }
}

/** @internal Resolve Node package routing while leaving application-owned loader behavior intact. */
export function ruleEcosystems(identity: string, alias?: string): readonly string[] {
  const loader = getDataLoader();
  const hinted = purlToEcosystems(identity);
  if (!loader.registryOwners) return hinted;
  const direct = loader.registryOwners(identity) ?? hinted;
  if (!alias || direct === BUNDLED_ECOSYSTEMS) return direct;
  const indirect = loader.registryOwners(alias) ?? purlToEcosystems(alias);
  return BUNDLED_ECOSYSTEMS.filter((ecosystem) => direct.includes(ecosystem) || indirect.includes(ecosystem));
}

/**
 * Checks whether an ecosystem's rules are currently loaded in memory.
 */
export function isEcosystemLoaded(ecosystem: string): boolean {
  return loadedRulesByEcosystem.has(ecosystem);
}

/**
 * Clears in-memory loaded data.
 * @internal Shared with tests and active data re-configuration.
 */
export function clearLoadedEcosystems(): void {
  loadedRulesByEcosystem.clear();
  loadedUnmaintained.clear();
  loadedSupportStatements.clear();
  loadedSupportContext.clear();
  inFlightLoads.clear();
  activeDataLoader = undefined;
  activeDataSource = undefined;
  loaderVersion++;
}

/**
 * Asynchronously loads and parses an ecosystem's rules.
 * Deduplicates in-flight calls so concurrent requests share a single load.
 */
export function loadEcosystem(ecosystem: string): Promise<readonly RegistryV2Rule[]> {
  const cached = loadedRulesByEcosystem.get(ecosystem);
  if (cached !== undefined) return Promise.resolve(cached);

  const inFlight = inFlightLoads.get(ecosystem);
  if (inFlight !== undefined) return inFlight;

  const promise = (async () => {
    try {
      const loader = getDataLoader();
      checkActiveDataChanged(loader);
      // Double-check cache in case another caller populated it
      const doubleCheck = loadedRulesByEcosystem.get(ecosystem);
      if (doubleCheck !== undefined) return doubleCheck;

      const raw = await loader.read(`registry/${ecosystem}.json`);
      const validated = validateRegistryV2(raw);
      compileRulesVers(validated.rules);
      loadedRulesByEcosystem.set(ecosystem, validated.rules);
      loadedUnmaintained.set(ecosystem, validated.unmaintained ?? []);
      loadedRuntimeSupport.set(ecosystem, validated.runtimeSupport ?? []);
      loadedSupportStatements.set(ecosystem, validated.supportStatements ?? []);
      loadedSupportContext.set(ecosystem, validated.supportContext ?? { claims: [] });
      return validated.rules;
    } finally {
      inFlightLoads.delete(ecosystem);
    }
  })();

  inFlightLoads.set(ecosystem, promise);
  return promise;
}

/**
 * Synchronously loads and parses an ecosystem's rules.
 * Uses cached data if already loaded; otherwise reads synchronously via active data loader.
 */
export function loadEcosystemSync(ecosystem: string): readonly RegistryV2Rule[] {
  const loader = getDataLoader();
  checkActiveDataChanged(loader);

  const cached = loadedRulesByEcosystem.get(ecosystem);
  if (cached !== undefined) return cached;

  if (typeof loader.readSync !== "function") {
    throw new EbbError(
      "data-unavailable",
      `The configured data loader does not support synchronous loading for ecosystem "${ecosystem}". ` +
        `Call await preload(["${ecosystem}"]) or await loadEcosystem("${ecosystem}") before calling check().`,
    );
  }

  const raw = loader.readSync(`registry/${ecosystem}.json`);
  const validated = validateRegistryV2(raw);
  compileRulesVers(validated.rules);
  loadedRulesByEcosystem.set(ecosystem, validated.rules);
  loadedUnmaintained.set(ecosystem, validated.unmaintained ?? []);
  loadedRuntimeSupport.set(ecosystem, validated.runtimeSupport ?? []);
  loadedSupportStatements.set(ecosystem, validated.supportStatements ?? []);
  loadedSupportContext.set(ecosystem, validated.supportContext ?? { claims: [] });
  return validated.rules;
}

/** Reads and caches support-context data for an ecosystem without loading its rules. @internal */
export function loadSupportContextData(ecosystem: string): SupportContextData | undefined {
  const loader = getDataLoader();
  checkActiveDataChanged(loader);
  const cached = loadedSupportContext.get(ecosystem);
  if (cached !== undefined) return cached;
  if (typeof loader.readSync !== "function") return undefined;
  try {
    const validated = validateRegistryV2(loader.readSync(`registry/${ecosystem}.json`));
    const data = validated.supportContext ?? { claims: [] };
    loadedSupportContext.set(ecosystem, data);
    return data;
  } catch {
    return undefined;
  }
}

/**
 * Preloads ecosystem lifecycle data in memory for fast synchronous lookups.
 * In browser/worker environments a custom loader can fetch data from the network during initialization.
 *
 * @param ecosystems - Optional list of ecosystem names to preload. If omitted, preloads all ecosystems.
 */
export async function preload(ecosystems?: readonly string[]): Promise<void> {
  const targets = ecosystems ?? BUNDLED_ECOSYSTEMS;
  await Promise.all(targets.map((eco) => loadEcosystem(eco)));
}
