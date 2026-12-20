import { canonicalJson } from "../../src/data-bundle.js";
import {
  type Declaration,
  DeclarationError,
  declarationIssue,
  declarationReference,
  declarationStructure,
  expandDeclaration,
  manifestComponent,
} from "../../src/validate/declaration.js";
import { locate, type Diagnostic } from "../../src/validate/discover.js";
import { standaloneValidators } from "../../src/validate/issues.js";
import { jsonSource, type Source, SourceError } from "../../src/validate/locations.js";
import { declarationSemantics } from "../../src/validate/semantic.js";
import { tomlSource } from "../../src/validate/toml.js";
import {
  type PinnedDeclarationRelease,
  type PinnedDeclarationSource,
  readNpmDeclarationSources,
  readPyPiDeclarationSources,
} from "./declared.js";
import type { DeclaredCandidate } from "./declared-candidates.js";
import { fetchJson } from "./types.js";
import type { ImporterContext } from "./types.js";

type ValidatedDeclaration = {
  declaration: Declaration;
  source: PinnedDeclarationSource;
};

export interface GateResult {
  gate: "release-commit" | "repository" | "schema";
  result: "pass" | "fail";
  reason?: string;
}

interface ReleaseResult {
  component: string;
  version: string;
  commit: string;
  /** `absent`: the release was read and publishes no declaration. `invalid`: it publishes one that fails a gate. */
  status: "valid" | "invalid" | "absent";
  declaration?: ValidatedDeclaration;
  gates: GateResult[];
  diagnostics: Diagnostic[];
}

const pass = (gate: GateResult["gate"]): GateResult => ({ gate, result: "pass" });
const fail = (gate: GateResult["gate"], reason: string): GateResult => ({ gate, result: "fail", reason });

/** The declaration must be at the full release commit, in the repository the published package names. */
export function commitGate(release: Pick<PinnedDeclarationRelease, "commit" | "repository" | "sources">): GateResult {
  if (!/^[a-f0-9]{40}$/u.test(release.commit)) return fail("release-commit", "the release has no full commit");
  const base = `https://raw.githubusercontent.com/${release.repository}/${release.commit}/`;
  const unpinned = release.sources.find(({ url }) => !url.toLowerCase().startsWith(base));
  return unpinned ? fail("release-commit", `${unpinned.url} is not at ${release.commit}`) : pass("release-commit");
}

/** Reject a fork or a mirror. Only the repository the package names can speak for the project. */
export async function repositoryGate(
  context: ImporterContext,
  repository: string,
  requireExactName = false,
): Promise<GateResult> {
  const metadata = await fetchJson<{ fork?: unknown; mirror_url?: unknown; full_name?: unknown } | null>(
    context,
    `https://api.github.com/repos/${repository}`,
    { redirect: "same-origin" },
  );
  if (metadata === null || typeof metadata !== "object")
    return fail("repository", `GitHub did not describe ${repository}`);
  if (requireExactName && metadata.full_name !== repository)
    return fail("repository", "GitHub repository name mismatch");
  if (metadata.fork !== false) return fail("repository", `${repository} is a fork`);
  if (metadata.mirror_url !== undefined && metadata.mirror_url !== null) {
    return fail("repository", `${repository} is a mirror`);
  }
  return pass("repository");
}

async function validateRelease(release: PinnedDeclarationRelease, checkedAt: string) {
  const { validateDeclaration } = await standaloneValidators();
  const diagnostics: Diagnostic[] = [];
  const component = manifestComponent(release.ecosystem, release.name);
  let selected: ValidatedDeclaration | undefined;
  let found = false;

  for (const file of release.sources) {
    const source = file.form === "pyproject.toml" ? tomlSource : jsonSource;
    let parsed: Source | undefined;
    try {
      parsed = source(file.path, file.text);
      if (file.form === "lifecycle.json") found = true;
      let candidate = parsed.input;
      let prefix = "";
      if (file.form !== "lifecycle.json") {
        const manifest = parsed.input as {
          name?: unknown;
          lifecycle?: unknown;
          project?: { name?: unknown };
          tool?: { lifecycle?: unknown };
        } | null;
        const npm = file.form === "package.json";
        const value = npm ? manifest?.lifecycle : manifest?.tool?.lifecycle;
        if (value === undefined) continue;
        found = true;
        prefix = npm ? "/lifecycle" : "/tool/lifecycle";
        if (manifestComponent(release.ecosystem, npm ? manifest?.name : manifest?.project?.name) !== component) {
          diagnostics.push(
            locate(
              parsed,
              declarationIssue("04", npm ? "/name" : "/project/name", `use the registry name for ${component}`),
            ),
          );
          continue;
        }
        if (npm && typeof value === "string") {
          const path = file.path.replace(/[^/]+$/u, "") + declarationReference(value);
          if (!release.sources.some((source) => source.path === path && source.form === "lifecycle.json")) {
            diagnostics.push(locate(parsed, declarationIssue("05", prefix, `missing referenced declaration ${path}`)));
          }
          continue;
        }
        candidate = expandDeclaration(component, value, prefix);
      }

      const issues = declarationStructure(candidate, validateDeclaration);
      const declaration = candidate as Declaration;
      if (issues.length === 0) {
        issues.push(...declarationSemantics(declaration));
        if (declaration.component !== component) {
          issues.push(declarationIssue("04", "/component", `use the registry identity ${component}`));
        }
        for (const [index, { released }] of (declaration.lines ?? []).entries()) {
          if (released && released.date > checkedAt) {
            issues.push(
              declarationIssue("03", `/lines/${index}/released/date`, "use a date on or before the observed day"),
            );
          }
        }
      }
      for (const issue of issues) diagnostics.push(locate(parsed, issue, prefix));
      if (issues.length > 0) continue;
      if (selected && canonicalJson(selected.declaration) !== canonicalJson(declaration)) {
        diagnostics.push(
          locate(parsed, declarationIssue("05", prefix, `declaration conflicts with ${selected.source.path}`)),
        );
      }
      selected ??= { declaration, source: file };
    } catch (error) {
      if (error instanceof DeclarationError && parsed) {
        diagnostics.push(locate(parsed, error.issue));
      } else if (error instanceof SourceError) {
        found = true;
        diagnostics.push({ ...declarationIssue("04", "", error.message), file: file.path, line: error.line });
      } else {
        throw error;
      }
    }
  }
  return { selected: diagnostics.length === 0 ? selected : undefined, diagnostics, found };
}

/** Read every release and record each gate. Only a release that passes all of them yields a declaration. */
async function readReleaseResults(context: ImporterContext, candidates?: readonly DeclaredCandidate[]) {
  const npm = await readNpmDeclarationSources(context, candidates);
  const pypi = await readPyPiDeclarationSources(context, candidates);
  const notes = [...npm.notes, ...pypi.notes];
  const results: ReleaseResult[] = [];
  const checkedAt = context.now.toISOString().slice(0, 10);
  for (const release of [...npm.releases, ...pypi.releases]) {
    const component = manifestComponent(release.ecosystem, release.name);
    const { selected, diagnostics, found } = await validateRelease(release, checkedAt);
    const base = { component, version: release.version, commit: release.commit, diagnostics };
    if (!found && diagnostics.length === 0) {
      results.push({ ...base, status: "absent", gates: [] });
      continue;
    }
    const gates: GateResult[] = [commitGate(release)];
    gates.push(
      selected && diagnostics.length === 0
        ? pass("schema")
        : fail("schema", diagnostics[0]?.message ?? "no valid declaration"),
    );
    // Ask GitHub only about projects that publish a declaration.
    gates.push(await repositoryGate(context, release.repository));
    const passed = gates.every(({ result }) => result === "pass");
    results.push({
      ...base,
      status: passed ? "valid" : "invalid",
      gates,
      ...(passed && selected ? { declaration: selected } : {}),
    });
    for (const { id, file, line, message } of diagnostics) {
      notes.push(`Skipped ${release.name}@${release.version}: ${id} ${file}:${line} ${message}`);
    }
    for (const { gate, result, reason } of gates) {
      if (result === "fail" && gate !== "schema") {
        notes.push(`Skipped ${release.name}@${release.version}: gate ${gate} failed: ${reason}`);
      }
    }
  }
  return { results, notes };
}

/** Find and validate both forms before any declaration is available for drafting. */
export async function readValidatedDeclarations(context: ImporterContext, candidates?: readonly DeclaredCandidate[]) {
  const { results, notes } = await readReleaseResults(context, candidates);
  const declarations = results.flatMap(({ declaration }) => (declaration ? [declaration] : []));
  const absent = results.filter(({ status }) => status === "absent");
  return { declarations, notes, results, absent };
}

/** How many candidate projects publish a declaration, and how many of those pass every gate. */
export async function declaredBaseline(context: ImporterContext, candidates?: readonly DeclaredCandidate[]) {
  const { results } = await readReleaseResults(context, candidates);
  const published = results.filter(({ status }) => status !== "absent");
  return {
    schemaVersion: "ebb.declared-baseline.v1",
    day: context.now.toISOString().slice(0, 10),
    candidates: candidates?.length ?? results.length,
    read: results.length,
    found: published.length,
    valid: results.filter(({ status }) => status === "valid").length,
    invalid: published
      .filter(({ status }) => status === "invalid")
      .map(({ component, gates, diagnostics }) => ({
        component,
        reasons: [
          ...gates.filter(({ result }) => result === "fail").map(({ gate, reason }) => `${gate}: ${reason}`),
          ...diagnostics.map(({ id, message }) => `${id}: ${message}`),
        ],
      })),
  };
}
