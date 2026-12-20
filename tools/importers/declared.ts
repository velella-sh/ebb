import { pep440Scheme } from "../../src/vers/pep440.js";
import { isValidStrictSemver } from "../../src/vers/semver.js";
import { DECLARED_CANDIDATES } from "./declared-candidates.js";
import type { DeclaredCandidate } from "./declared-candidates.js";
import { NPM_NAME, registryUrl } from "./npm.js";
import { normalizeProject, PYPI_NAME } from "./pypi.js";
import { fetchJson, ImporterError } from "./types.js";
import type { FetchOptions, ImporterContext } from "./types.js";

type JsonObject = Record<string, unknown>;

const isObject = (value: unknown): value is JsonObject =>
  value !== null && typeof value === "object" && !Array.isArray(value);
const fullCommit = (value: unknown): value is string => typeof value === "string" && /^[a-f0-9]{40}$/iu.test(value);

export interface NpmDeclaration {
  package: string;
  version: string;
  source: string;
  commit?: string;
  /** Unvalidated maintainer input for the next stage of the importer. */
  declaration: JsonObject;
}

/** Accept relative file paths only. Construct the URL from encoded segments below. */
function segments(path: string): string[] | undefined {
  if (/[\\:%?#\p{Cc}]/u.test(path)) return undefined;
  const parts = path.replace(/^\.\//u, "").split("/");
  return parts.every((part) => part && part !== "." && part !== "..") ? parts : undefined;
}

function githubRepository(url: unknown) {
  if (typeof url !== "string") return undefined;
  const slug =
    /^(?:github:|(?:git\+)?https:\/\/github\.com\/|(?:git\+)?ssh:\/\/git@github\.com\/|git@github\.com:)([a-z\d](?:[a-z\d-]*[a-z\d])?\/[a-z\d_.-]+?)(?:\.git)?\/?$/iu.exec(
      url,
    )?.[1];
  return slug && !slug.endsWith("/.") && !slug.endsWith("/..") ? slug : undefined;
}

function pinnedSource(repository: string, commit: string, path: string[]) {
  return `https://raw.githubusercontent.com/${repository}/${commit.toLowerCase()}/${path.map(encodeURIComponent).join("/")}`;
}

export function npmLocation(manifest: JsonObject) {
  const commit = manifest.gitHead;
  if (!fullCommit(commit)) return undefined;

  const repo = manifest.repository;
  const slug = githubRepository(isObject(repo) ? repo.url : repo);
  if (!slug) return undefined;

  const directory = isObject(repo) ? repo.directory : undefined;
  const prefix =
    directory === undefined || directory === "" || directory === "."
      ? []
      : typeof directory === "string"
        ? segments(directory.replace(/\/$/u, ""))
        : undefined;
  return prefix ? { repository: slug, commit: commit.toLowerCase(), prefix } : undefined;
}

function pinnedFile(manifest: JsonObject, path: string) {
  const location = npmLocation(manifest);
  const file = path.endsWith(".json") ? segments(path) : undefined;
  if (!location || !file?.length) return undefined;
  const { repository, commit, prefix } = location;
  return { commit, source: pinnedSource(repository, commit, [...prefix, ...file]) };
}

const notFound = (error: unknown) => error instanceof ImporterError && /HTTP 404\b/u.test(error.message);

async function optionalText(context: ImporterContext, source: string, redirect: FetchOptions["redirect"] = "error") {
  try {
    return await context.fetchText(source, { redirect });
  } catch (error) {
    if (!notFound(error)) throw error;
    return undefined;
  }
}

async function npmManifest(context: ImporterContext, name: string, notes: string[]) {
  if (!NPM_NAME.test(name)) {
    notes.push(`Skipped ${name}: invalid npm package name.`);
    return undefined;
  }
  const metadata = registryUrl(name);
  let latest: unknown;
  try {
    latest = await fetchJson<unknown>(context, metadata, { redirect: "error" });
  } catch (error) {
    if (!notFound(error)) throw error;
    notes.push(`Skipped ${name}: not found in the npm registry.`);
    return undefined;
  }
  if (
    !isObject(latest) ||
    latest.name !== name ||
    typeof latest.version !== "string" ||
    !isValidStrictSemver(latest.version)
  ) {
    throw new ImporterError(`Invalid latest npm manifest for ${name}.`);
  }
  return { latest, metadata, version: latest.version };
}

/** Read the latest npm package metadata, and retrieve relative files only at the published commit. */
export async function readNpmDeclarations(
  context: ImporterContext,
  candidates: readonly Pick<DeclaredCandidate, "ecosystem" | "name">[] = DECLARED_CANDIDATES,
): Promise<{ declarations: NpmDeclaration[]; notes: string[] }> {
  const declarations: NpmDeclaration[] = [];
  const notes: string[] = [];

  for (const { ecosystem, name } of candidates) {
    if (ecosystem !== "npm") continue;
    const manifest = await npmManifest(context, name, notes);
    if (!manifest) continue;
    const { latest, metadata, version } = manifest;
    const { lifecycle } = latest;
    if (lifecycle === undefined) continue;
    if (isObject(lifecycle)) {
      declarations.push({ package: name, version, source: metadata, declaration: lifecycle });
      continue;
    }
    if (typeof lifecycle !== "string") {
      notes.push(`Skipped ${name}@${version}: lifecycle must be an object or a relative JSON path.`);
      continue;
    }
    const pinned = pinnedFile(latest, lifecycle);
    if (!pinned) {
      notes.push(
        `Skipped ${name}@${version}: cannot pin the declaration to a public GitHub repository, full gitHead and relative JSON path.`,
      );
      continue;
    }

    const body = await optionalText(context, pinned.source);
    if (body === undefined) {
      notes.push(`Skipped ${name}@${version}: declaration unavailable at published commit ${pinned.commit}.`);
      continue;
    }
    const declaration = parsedObject(body);
    if (!declaration) {
      notes.push(`Skipped ${name}@${version}: the pinned file must contain a JSON object.`);
      continue;
    }
    declarations.push({ package: name, version, ...pinned, declaration });
  }
  return { declarations, notes };
}

const sourceLabels = new Set(["source", "source code", "source repository", "code", "repo", "repository", "github"]);

function validPyPiVersion(value: unknown): value is string {
  if (typeof value !== "string" || value.trim() !== value) return false;
  try {
    pep440Scheme.compare(value, value);
    return true;
  } catch {
    return false;
  }
}

function sourceRepositories(value: unknown): string[] {
  if (!isObject(value)) return [];
  return [
    ...new Set(
      Object.entries(value)
        .filter(
          ([label, url]) =>
            sourceLabels.has(label.trim().toLowerCase().replace(/[-_]+/gu, " ")) &&
            typeof url === "string" &&
            url.startsWith("https://"),
        )
        .map(([, url]) => githubRepository(url)?.toLowerCase())
        .filter((repository) => repository !== undefined),
    ),
  ];
}

async function resolveTag(context: ImporterContext, repository: string, tag: string) {
  const git = `https://api.github.com/repos/${repository}/git`;
  const reference = await optionalText(context, `${git}/ref/tags/${encodeURIComponent(tag)}`, "same-origin");
  if (reference === undefined) return undefined;
  const value: unknown = JSON.parse(reference);
  if (!isObject(value) || value.ref !== `refs/tags/${tag}`) {
    throw new ImporterError(`GitHub returned an unexpected reference for ${repository} tag ${tag}.`);
  }
  let object = value.object;
  const seen = new Set<string>();
  while (isObject(object) && fullCommit(object.sha)) {
    const sha = object.sha.toLowerCase();
    if (object.type === "commit") return sha;
    if (object.type !== "tag" || seen.has(sha) || seen.size === 5) break;
    seen.add(sha);
    const body = await optionalText(context, `${git}/tags/${sha}`, "same-origin");
    if (body === undefined) break;
    const annotation: unknown = JSON.parse(body);
    if (!isObject(annotation) || annotation.sha !== sha) break;
    object = annotation.object;
  }
  throw new ImporterError(`GitHub tag ${repository}@${tag} did not resolve to a full commit.`);
}

export interface PinnedDeclarationSource {
  readonly form: "lifecycle.json" | "package.json" | "pyproject.toml";
  readonly path: string;
  readonly url: string;
  readonly text: string;
}

export interface PinnedDeclarationRelease {
  readonly ecosystem: DeclaredCandidate["ecosystem"];
  readonly name: string;
  readonly version: string;
  readonly commit: string;
  /** The lowercase `owner/name` the published package names as its source repository. */
  readonly repository: string;
  readonly sources: PinnedDeclarationSource[];
}

function parsedObject(text: string | undefined) {
  if (text === undefined) return undefined;
  try {
    const value: unknown = JSON.parse(text);
    return isObject(value) ? value : undefined;
  } catch {
    return undefined;
  }
}

/** Re-read both npm declaration forms at gitHead before using them as source evidence. */
export async function readNpmDeclarationSources(
  context: ImporterContext,
  candidates: readonly Pick<DeclaredCandidate, "ecosystem" | "name" | "declarationPath">[] = DECLARED_CANDIDATES,
): Promise<{ releases: PinnedDeclarationRelease[]; notes: string[] }> {
  const releases: PinnedDeclarationRelease[] = [];
  const notes: string[] = [];
  for (const { ecosystem, name, declarationPath } of candidates) {
    if (ecosystem !== "npm") continue;
    const manifest = await npmManifest(context, name, notes);
    if (!manifest) continue;
    const { latest, version } = manifest;
    const location = npmLocation(latest);
    if (!location) {
      if (latest.lifecycle !== undefined || declarationPath !== undefined) {
        notes.push(`Skipped ${name}@${version}: declaration has no pinned GitHub source commit.`);
      }
      continue;
    }

    const { repository, commit, prefix } = location;
    const sources: PinnedDeclarationSource[] = [];
    const collect = async (path: string, form: PinnedDeclarationSource["form"] = "lifecycle.json") => {
      const existing = sources.find((source) => source.path === path);
      if (existing) return existing.text;
      const url = pinnedSource(repository, commit, path.split("/"));
      const body = await optionalText(context, url);
      if (body !== undefined) sources.push({ form, path, url, text: body });
      return body;
    };
    await collect("lifecycle.json");
    const packagePath = [...prefix, "package.json"].join("/");
    const packageText = await collect(packagePath, "package.json");
    if (packageText === undefined && latest.lifecycle !== undefined) {
      notes.push(`Skipped ${name}@${version}: package.json could not be pinned at ${commit}.`);
      continue;
    }
    const lifecycle = parsedObject(packageText)?.lifecycle;
    const reference = typeof lifecycle === "string" && lifecycle.endsWith(".json") ? segments(lifecycle) : undefined;
    if (reference) await collect([...prefix, ...reference].join("/"));
    if (declarationPath !== undefined) {
      const reviewed = declarationPath.endsWith(".json") ? segments(declarationPath)?.join("/") : undefined;
      if (!reviewed || (await collect(reviewed)) === undefined) {
        notes.push(`Skipped ${name}@${version}: reviewed JSON declaration path is invalid or missing at ${commit}.`);
        continue;
      }
    }
    if (sources.length)
      releases.push({ ecosystem, name, version, commit, repository: repository.toLowerCase(), sources });
  }
  return { releases, notes };
}

/** Retrieve declaration inputs at a PyPI release tag. The validator reads the contents separately. */
export async function readPyPiDeclarationSources(
  context: ImporterContext,
  candidates: readonly Pick<DeclaredCandidate, "ecosystem" | "name" | "declarationPath">[] = DECLARED_CANDIDATES,
): Promise<{ releases: PinnedDeclarationRelease[]; notes: string[] }> {
  const releases: PinnedDeclarationRelease[] = [];
  const notes: string[] = [];
  for (const { ecosystem, name, declarationPath } of candidates) {
    if (ecosystem !== "pypi") continue;
    if (!PYPI_NAME.test(name)) {
      notes.push(`Skipped ${name}: invalid PyPI project name.`);
      continue;
    }
    const project = normalizeProject(name);
    const metadata = await optionalText(context, `https://pypi.org/pypi/${project}/json`);
    if (metadata === undefined) {
      notes.push(`Skipped ${name}: not found in the PyPI registry.`);
      continue;
    }
    const value: unknown = JSON.parse(metadata);
    const info = isObject(value) ? value.info : undefined;
    if (
      !isObject(info) ||
      typeof info.name !== "string" ||
      !PYPI_NAME.test(info.name) ||
      normalizeProject(info.name) !== project ||
      !validPyPiVersion(info.version)
    ) {
      throw new ImporterError(`Invalid latest PyPI metadata for ${name}.`);
    }
    const { version } = info;
    const repositories = sourceRepositories(info.project_urls);
    const [repository] = repositories;
    if (!repository || repositories.length !== 1) {
      notes.push(`Skipped ${name}@${version}: PyPI does not identify a single GitHub source repository.`);
      continue;
    }
    const paths = new Set(["lifecycle.json", "pyproject.toml"]);
    let reviewedPath: string | undefined;
    if (declarationPath !== undefined) {
      reviewedPath = segments(declarationPath)?.join("/");
      if (!reviewedPath || !(reviewedPath.endsWith(".json") || reviewedPath.split("/").at(-1) === "pyproject.toml")) {
        notes.push(`Skipped ${name}@${version}: invalid reviewed declaration path.`);
        continue;
      }
      paths.add(reviewedPath);
    }

    const plain = await resolveTag(context, repository, version);
    const prefixed = await resolveTag(context, repository, `v${version}`);
    const commit = plain ?? prefixed;
    if (!commit || (plain && prefixed && plain !== prefixed)) {
      notes.push(`Skipped ${name}@${version}: no unambiguous release tag resolves to a commit.`);
      continue;
    }
    const sources: PinnedDeclarationSource[] = [];
    for (const path of paths) {
      const url = pinnedSource(repository, commit, path.split("/"));
      const body = await optionalText(context, url);
      if (body !== undefined) {
        sources.push({ form: path.endsWith(".json") ? "lifecycle.json" : "pyproject.toml", path, url, text: body });
      }
    }
    if (reviewedPath && !sources.some(({ path }) => path === reviewedPath)) {
      notes.push(`Skipped ${name}@${version}: reviewed declaration path is missing at ${commit}.`);
    } else {
      releases.push({ ecosystem, name: project, version, commit, repository: repository.toLowerCase(), sources });
    }
  }
  return { releases, notes };
}
