import { readFileSync } from "node:fs";
import { join } from "node:path";
import { Ajv2020, type ValidateFunction } from "ajv/dist/2020.js";
import { compareStrictSemver } from "../../src/vers/semver.js";
import { git } from "./baseline.js";

interface Deprecation {
  schema: string;
  pointer: string;
  description: string;
  replacement: string;
  announcedIn: string;
  removeIn: string;
}

interface SurfaceDeprecation {
  id: string;
  kind: string;
  name: string;
  description: string;
  replacement: string;
  guide: string;
  announcedIn: string;
  removeIn: string;
}

interface Register {
  entries: Deprecation[];
  contracts?: (Omit<Deprecation, "schema"> & { file: string })[];
  surfaces?: SurfaceDeprecation[];
  waivers?: { file: string; pointer: string; version: string; reason: string }[];
  frozen: string[];
}

const registerPath = "schemas/deprecations.json";
let validator: ValidateFunction<Register> | undefined;

export function parseRegister(value: unknown): Register {
  const validate = (validator ??= new Ajv2020({ allErrors: true }).compile<Register>(
    JSON.parse(readFileSync(new URL("../../../schemas/deprecations.v1.schema.json", import.meta.url), "utf8")),
  ));
  if (!validate(value)) throw new Error(`Invalid schema deprecation register: ${JSON.stringify(validate.errors)}`);
  const seen = new Set<string>();
  for (const entry of value.entries) {
    const key = `${entry.schema}#${entry.pointer}`;
    if (seen.has(key)) throw new Error(`Duplicate deprecation entry for ${key}.`);
    seen.add(key);
    if (compareStrictSemver(entry.announcedIn, entry.removeIn) >= 0) {
      throw new Error(`Removal version for ${key} must follow its announcement version.`);
    }
  }
  const surfaceIds = new Set<string>();
  const contractPointers = new Set<string>();
  for (const entry of value.contracts ?? []) {
    const key = `${entry.file}#${entry.pointer}`;
    if (contractPointers.has(key)) throw new Error(`Duplicate contract deprecation ${key}.`);
    contractPointers.add(key);
    if (compareStrictSemver(entry.announcedIn, entry.removeIn) >= 0) {
      throw new Error(`Removal version for ${key} must follow its announcement version.`);
    }
  }
  for (const surface of value.surfaces ?? []) {
    if (surfaceIds.has(surface.id)) throw new Error(`Duplicate surface deprecation ${surface.id}.`);
    surfaceIds.add(surface.id);
    if (compareStrictSemver(surface.announcedIn, surface.removeIn) >= 0) {
      throw new Error(`Removal version for surface ${surface.id} must follow its announcement version.`);
    }
  }
  return value;
}

export function readRegister(workspace: string, commit?: string): Register {
  if (commit !== undefined && !git(workspace, "ls-tree", "--name-only", commit, "--", registerPath)) {
    return { entries: [], frozen: [] };
  }
  const text =
    commit === undefined
      ? readFileSync(join(workspace, registerPath), "utf8")
      : git(workspace, "show", `${commit}:${registerPath}`);
  return parseRegister(JSON.parse(text));
}

/** A closed field inside an otherwise open extension object. */
export function extensionRemoval(pointer: string) {
  const match = /^\/properties\/(x-(?:[a-z0-9-]+|\*))(?:\/properties\/([A-Za-z0-9]+))?$/.exec(pointer);
  if (!match) return;
  const [, extension, field] = match;
  const constraint = field ? { type: "object", properties: { [field]: false } } : false;
  return extension === "x-*"
    ? { patternProperties: { "^x-": constraint } }
    : { properties: { [extension!]: constraint } };
}

export function removalsFor(version: string, register: Register) {
  return [...register.entries, ...(register.contracts ?? []), ...(register.surfaces ?? [])]
    .filter((entry) => entry.removeIn === version)
    .map((entry) => ({
      notice: "v" + entry.announcedIn,
      path: "id" in entry ? entry.id : ("schema" in entry ? entry.schema : entry.file) + "#" + entry.pointer,
      description: entry.description,
      replacement: entry.replacement,
    }));
}
