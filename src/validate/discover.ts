import { readFile, realpath } from "node:fs/promises";
import { basename, dirname, isAbsolute, relative, resolve, sep } from "node:path";
import { isDeepStrictEqual } from "node:util";
import {
  type Declaration,
  DeclarationError,
  declarationIssue,
  declarationReference,
  declarationStructure,
  expandDeclaration,
  manifestComponent,
} from "./declaration.js";
import type { Issue, SchemaValidator } from "./issues.js";
import { jsonSource, SourceError, sourceLine, type Source } from "./locations.js";
import { declarationSemantics } from "./semantic.js";
import { tomlSource } from "./toml.js";

export interface Diagnostic extends Issue {
  file: string;
  line: number;
}

export function locate(source: Source, issue: Issue, prefix = ""): Diagnostic {
  const pointer = prefix + issue.pointer;
  return { ...issue, pointer, file: source.file, line: sourceLine(source.lines, pointer) };
}

export async function readSource(path: string, cwd: string, optional = false): Promise<Source | undefined> {
  const file = relative(cwd, path) || ".";
  let text: string;
  try {
    text = await readFile(path, "utf8");
  } catch (error) {
    if (optional && (error as NodeJS.ErrnoException).code === "ENOENT") return undefined;
    throw error;
  }
  return basename(path) === "pyproject.toml" ? tomlSource(file, text) : jsonSource(file, text);
}

type Candidate = { source: Source; prefix: string; input: unknown; component?: string };

async function readManifest(source: Source, path: string, cwd: string): Promise<Candidate | undefined> {
  const manifest = source.input as {
    name?: unknown;
    lifecycle?: unknown;
    project?: { name?: unknown };
    tool?: { lifecycle?: unknown };
  } | null;
  const npm = basename(path) === "package.json";
  const input = npm ? manifest?.lifecycle : manifest?.tool?.lifecycle;
  if (input === undefined) return undefined;
  const component = manifestComponent(npm ? "npm" : "pypi", npm ? manifest?.name : manifest?.project?.name);
  if (npm && typeof input === "string") {
    const reference = declarationReference(input);
    const parent = dirname(path);
    try {
      const canonical = await realpath(resolve(parent, reference));
      const inside = relative(await realpath(parent), canonical);
      if (isAbsolute(inside) || inside === ".." || inside.startsWith(`..${sep}`)) {
        throw new DeclarationError(
          declarationIssue("04", "/lifecycle", "referenced JSON must stay inside the package"),
        );
      }
      const referenced = (await readSource(canonical, cwd))!;
      return { source: referenced, prefix: "", input: referenced.input, component };
    } catch (error) {
      if (error instanceof DeclarationError || error instanceof SourceError) throw error;
      throw new DeclarationError(declarationIssue("05", "/lifecycle", `cannot read referenced JSON ${reference}`));
    }
  }

  const prefix = npm ? "/lifecycle" : "/tool/lifecycle";
  return { source, prefix, input: expandDeclaration(component, input, prefix) };
}

export async function discover(
  path: string,
  directory: boolean,
  cwd: string,
  validate: SchemaValidator,
  input?: Source,
): Promise<{ file: string; diagnostics: Diagnostic[] }> {
  const root = relative(cwd, path) || ".";
  const paths = directory
    ? ["lifecycle.json", "package.json", "pyproject.toml"].map((name) => resolve(path, name))
    : [path];
  const diagnostics: Diagnostic[] = [];
  let selected: { doc: Declaration; file: string } | undefined;

  for (const entry of paths) {
    let source: Source | undefined;
    try {
      source = input ?? (await readSource(entry, cwd, directory));
      if (!source) continue;
      const candidate = ["package.json", "pyproject.toml"].includes(basename(entry))
        ? await readManifest(source, entry, cwd)
        : { source, prefix: "", input: source.input };
      if (!candidate) continue;
      const doc = candidate.input as Declaration;
      const issues = declarationStructure(doc, validate);
      if (issues.length === 0) issues.push(...declarationSemantics(doc));
      if (candidate.component && issues.length === 0 && doc.component !== candidate.component) {
        issues.push(declarationIssue("04", "/component", `use the manifest's component ${candidate.component}`));
      }
      diagnostics.push(...issues.map((issue) => locate(candidate.source, issue, candidate.prefix)));
      if (issues.length) continue;
      if (selected && !isDeepStrictEqual(doc, selected.doc)) {
        diagnostics.push(
          locate(
            candidate.source,
            declarationIssue("05", "", `declaration conflicts with ${selected.file}`),
            candidate.prefix,
          ),
        );
      }
      selected ??= { doc, file: candidate.source.file };
    } catch (error) {
      if (error instanceof DeclarationError && source) diagnostics.push(locate(source, error.issue));
      else if (error instanceof SourceError) {
        diagnostics.push({ ...declarationIssue("04", "", error.message), file: error.file, line: error.line });
      } else {
        throw error;
      }
    }
  }

  if (!selected && !diagnostics.length) {
    diagnostics.push({ ...declarationIssue("05", "", "no lifecycle declaration found"), file: root, line: 1 });
  }
  return { file: selected?.file ?? root, diagnostics };
}
