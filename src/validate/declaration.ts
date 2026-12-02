import { normalizePurl } from "../purl.js";
import { errorPointer, type Issue, type SchemaValidator } from "./issues.js";

export const declarationSchemaId = "https://velella.sh/ebb/schemas/lifecycle/1.0/declaration.schema.json";

export const milestoneNames = ["endOfActiveSupport", "endOfSupport", "endOfExtendedSupport", "endOfLife"] as const;
type Day = string | { date: string; planned: true };
type Line = {
  versions: string;
  released?: { version: string; date: string };
} & Partial<Record<(typeof milestoneNames)[number], Day>>;
export type Declaration = { component: string; policy?: string; cle?: string; lines?: Line[] };

export class DeclarationError extends Error {
  constructor(public readonly issue: Issue) {
    super(issue.id);
  }
}

export function declarationIssue(requirement: string, pointer: string, message: string): Issue {
  return { id: `ELF-DECLARATION-${requirement}`, pointer, message };
}

export function https(value: string) {
  const url = URL.canParse(value) ? new URL(value) : undefined;
  return url?.protocol === "https:" && !url.username && !url.password ? url : undefined;
}

export function declarationStructure(input: unknown, validate: SchemaValidator): Issue[] {
  if (validate(input)) return [];
  const field = input && typeof input === "object" ? input : {};
  const errors = validate.errors ?? [];
  const both = Object.hasOwn(field, "cle") && Object.hasOwn(field, "lines");
  // An unsuccessful oneOf includes errors for both legal forms; the oneOf error describes the choice.
  return errors
    .filter(
      ({ instancePath, keyword, params }) =>
        instancePath !== "" || keyword !== "required" || !["lines", "cle"].includes(String(params.missingProperty)),
    )
    .map((error) => {
      const field = errorPointer(error);
      if (field === "" && error.keyword === "oneOf") {
        return declarationIssue(both ? "06" : "02", both ? "/cle" : "", "provide exactly one of lines or cle");
      }
      const code =
        field === "/cle" ? "06" : /^\/lines\/\d+\/endOf/.test(field) ? "03" : field.startsWith("/lines") ? "02" : "01";
      return declarationIssue(code, field, error.message ?? error.keyword);
    });
}

export function manifestComponent(format: "npm" | "pypi", name: unknown): string {
  const npm = format === "npm";
  if (
    typeof name !== "string" ||
    !(npm ? /^(?:@[a-z0-9._-]+\/)?[a-z0-9._-]+$/u.test(name) : /^[A-Za-z\d](?:[A-Za-z\d._-]*[A-Za-z\d])?$/u.test(name))
  ) {
    throw new DeclarationError(declarationIssue("04", npm ? "/name" : "/project/name", "provide a valid package name"));
  }
  const normalized = npm ? name.replace(/^@/u, "%40") : name.replace(/[-_.]+/gu, "-");
  return normalizePurl(`pkg:${format}/${normalized}`);
}

export function declarationReference(value: string): string {
  const path = value.replace(/^\.\//u, "");
  if (
    !path.endsWith(".json") ||
    /[\\:%?#\p{Cc}]/u.test(path) ||
    path.split("/").some((part) => !part || part === "." || part === "..")
  ) {
    throw new DeclarationError(declarationIssue("04", "/lifecycle", "use a local JSON path inside the package"));
  }
  return path;
}

export function expandDeclaration(component: string, value: unknown, pointer: string): unknown {
  if (!value || typeof value !== "object" || Array.isArray(value) || "$schema" in value || "component" in value) {
    throw new DeclarationError(declarationIssue("04", pointer, "use an object without $schema or component"));
  }
  return { $schema: declarationSchemaId, component, ...value };
}
