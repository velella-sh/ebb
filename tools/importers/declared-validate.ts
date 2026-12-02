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
import type { ImporterContext } from "./types.js";

type ValidatedDeclaration = {
  declaration: Declaration;
  source: PinnedDeclarationSource;
};

async function validateRelease(release: PinnedDeclarationRelease, checkedAt: string) {
  const { validateDeclaration } = await standaloneValidators();
  const diagnostics: Diagnostic[] = [];
  const component = manifestComponent(release.ecosystem, release.name);
  let selected: ValidatedDeclaration | undefined;

  for (const file of release.sources) {
    const source = file.form === "pyproject.toml" ? tomlSource : jsonSource;
    let parsed: Source | undefined;
    try {
      parsed = source(file.path, file.text);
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
        diagnostics.push({ ...declarationIssue("04", "", error.message), file: file.path, line: error.line });
      } else {
        throw error;
      }
    }
  }
  return { selected: diagnostics.length === 0 ? selected : undefined, diagnostics };
}

/** Find and validate both forms before any declaration is available for drafting. */
export async function readValidatedDeclarations(context: ImporterContext, candidates?: readonly DeclaredCandidate[]) {
  const npm = await readNpmDeclarationSources(context, candidates);
  const pypi = await readPyPiDeclarationSources(context, candidates);
  const notes = [...npm.notes, ...pypi.notes];
  const declarations: ValidatedDeclaration[] = [];
  const checkedAt = context.now.toISOString().slice(0, 10);
  for (const release of [...npm.releases, ...pypi.releases]) {
    const { selected, diagnostics } = await validateRelease(release, checkedAt);
    if (selected) declarations.push(selected);
    for (const { id, file, line, message } of diagnostics) {
      notes.push(`Skipped ${release.name}@${release.version}: ${id} ${file}:${line} ${message}`);
    }
  }
  return { declarations, notes };
}
