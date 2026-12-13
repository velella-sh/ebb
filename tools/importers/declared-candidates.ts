import { readFile } from "node:fs/promises";
import { join } from "node:path";

export interface DeclaredCandidate {
  readonly ecosystem: "npm" | "pypi";
  readonly name: string;
  readonly reason: string;
  readonly githubRepositoryId?: number;
  readonly declarationPath?: string;
}

// Seed candidates. A project outside this list is still read when it is in a selection or already indexed.
const reviewed: readonly DeclaredCandidate[] = [
  {
    ecosystem: "npm",
    name: "@velella/ebb",
    reason: "Ebb checks its own published metadata.",
    githubRepositoryId: 1450650180,
  },
  { ecosystem: "npm", name: "typescript", reason: "The TypeScript compiler builds Ebb and is widely used across npm." },
  { ecosystem: "pypi", name: "pip", reason: "PyPA recommends pip as the standard installer for PyPI projects." },
];

// The initial inventory includes every npm and PyPI identity with a checked-in Ebb rule.
// Keep these names sorted.
export const ruledPackages = {
  npm: [
    "@angular/core",
    "@hapi/joi",
    "@humanwhocodes/config-array",
    "@humanwhocodes/object-schema",
    "@npmcli/move-file",
    "@nuxt/types",
    "@nuxt/typescript-build",
    "@types/bcryptjs",
    "@types/diff",
    "@types/dompurify",
    "@types/dotenv",
    "@types/emoji-regex",
    "@types/form-data",
    "@types/glob",
    "@types/jest",
    "@types/koa-helmet",
    "@types/koa-useragent",
    "@types/minimatch",
    "@types/pako",
    "@types/react-virtualized-auto-sizer",
    "@types/react-window",
    "@types/refractor",
    "@types/sanitize-filename",
    "@types/sequelize",
    "@types/socket.io-client",
    "@types/uuid",
    "abab",
    "are-we-there-yet",
    "babel-eslint",
    "babel-preset-es2015",
    "boom",
    "cryptiles",
    "crypto-js",
    "domexception",
    "eslint",
    "eslint-plugin-nuxt",
    "figgy-pudding",
    "fstream",
    "gauge",
    "gulp-util",
    "har-validator",
    "i18next-parser",
    "inflight",
    "istanbul",
    "jade",
    "karma-phantomjs-launcher",
    "koa-router",
    "left-pad",
    "lodash.get",
    "lodash.isequal",
    "natives",
    "next",
    "node-pre-gyp",
    "node-sass",
    "nomnom",
    "npmlog",
    "osenv",
    "popper.js",
    "protractor",
    "q",
    "querystring",
    "react-beautiful-dnd",
    "react-native",
    "read-package-json",
    "request",
    "request-promise",
    "request-promise-native",
    "resolve-url",
    "rollup-plugin-babel",
    "rollup-plugin-terser",
    "sntp",
    "socket.io-redis",
    "source-map-url",
    "sourcemap-codec",
    "stable",
    "tslint",
    "uglify-es",
    "uuid",
    "vue",
    "vue2-script-setup-transform",
    "w3c-hr-time",
  ],
  pypi: [
    "agentops-toolkit",
    "aiohttp-valera-validator",
    "api-shield",
    "apisec-code-bolt",
    "argparse",
    "asyncio-requests",
    "batchnotebook",
    "cmip-ref",
    "datacommons",
    "distribute",
    "django",
    "django-celery",
    "django-nose",
    "enum",
    "ghops",
    "goobook",
    "google-cloud",
    "headroom-cli",
    "imagej",
    "ipaddr",
    "llama-index-experimental",
    "mondobrain",
    "multimodal-timesfm",
    "nose",
    "opennms-api-wrapper",
    "pathlib",
    "pep8",
    "pil",
    "poetry-version-plugin",
    "pycrypto",
    "pyinj",
    "pytest-runner",
    "saroku",
    "seofleet-cli",
    "sklearn",
    "superlinked",
    "superlinked-server",
    "typing",
    "urllib3",
    "vsdeband",
    "vsscale",
  ],
} as const;

const byName = new Map<string, DeclaredCandidate>();
for (const ecosystem of ["npm", "pypi"] as const) {
  for (const name of ruledPackages[ecosystem]) {
    byName.set(`${ecosystem}:${name}`, { ecosystem, name, reason: "Has a lifecycle rule in the Ebb registry." });
  }
}
for (const candidate of reviewed) byName.set(`${candidate.ecosystem}:${candidate.name}`, candidate);

export const DECLARED_CANDIDATES: readonly DeclaredCandidate[] = [
  reviewed[0]!,
  ...[...byName.keys()]
    .sort()
    .filter((key) => key !== "npm:@velella/ebb")
    .map((key) => byName.get(key)!),
];

export interface DeclaredSelection {
  readonly npm: readonly string[];
  readonly pypi: readonly string[];
}

const componentName = (component: string) => {
  const match = /^pkg:(npm|pypi)\/(.+)$/u.exec(component);
  return match ? { ecosystem: match[1] as "npm" | "pypi", name: decodeURIComponent(match[2]!) } : undefined;
};

/**
 * The automatic candidate list: the seed list, the selected popular packages and every project
 * already indexed. A candidate only yields rules when it publishes a declaration that passes the gates,
 * so nothing here needs a manual review.
 */
export function autoCandidates(
  selection: DeclaredSelection,
  indexed: readonly string[] = [],
  seed: readonly DeclaredCandidate[] = DECLARED_CANDIDATES,
  batch?: { size: number; turn: number },
): readonly DeclaredCandidate[] {
  const all = new Map<string, DeclaredCandidate>();
  const add = (candidate: DeclaredCandidate) => {
    const key = `${candidate.ecosystem}:${candidate.name.toLowerCase()}`;
    if (!all.has(key)) all.set(key, candidate);
  };
  for (const candidate of seed) add(candidate);
  // A run reads a rotating window of the selection so it fits the job's time limit and every package is reached in
  // turn. Seeds and indexed projects are always read, so a dropped declaration is noticed every run.
  const listed = (["npm", "pypi"] as const).flatMap((ecosystem) =>
    selection[ecosystem].map((name) => ({ ecosystem, name })),
  );
  const start = batch && listed.length ? (batch.turn * batch.size) % listed.length : 0;
  const window = batch
    ? Array.from({ length: Math.min(batch.size, listed.length) }, (_, i) => listed[(start + i) % listed.length]!)
    : listed;
  for (const { ecosystem, name } of window) add({ ecosystem, name, reason: "In the popular package selection." });
  for (const component of indexed) {
    const parsed = componentName(component);
    if (parsed) add({ ...parsed, reason: "Already has a validated declaration in the index." });
  }
  return [...all.values()];
}

/** Read the checked-in popular package selections. */
export async function readSelection(root: string): Promise<DeclaredSelection> {
  const read = async (file: string) =>
    JSON.parse(await readFile(join(root, "tools", "importers", "selection", file), "utf8"));
  const [npm, pypi] = await Promise.all([read("npm-top.json"), read("pypi-top.json")]);
  return {
    npm: (npm.packages as { name: string }[]).map(({ name }) => name),
    pypi: pypi.names as string[],
  };
}
