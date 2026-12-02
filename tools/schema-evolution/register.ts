import { readFileSync } from "node:fs";
import { join } from "node:path";
import { Ajv2020 } from "ajv/dist/2020.js";
import { git } from "./baseline.js";

interface Deprecation {
  schema: string;
  pointer: string;
  description: string;
  replacement: string;
  announcedIn: string;
  removeIn: string;
}

interface Register {
  entries: Deprecation[];
  frozen: string[];
}

const registerPath = "schemas/deprecations.json";
const validate = new Ajv2020({ allErrors: true }).compile<Register>(
  JSON.parse(readFileSync(new URL("../../../schemas/deprecations.v1.schema.json", import.meta.url), "utf8")),
);

export function compareVersions(first: string, last: string): number {
  const a = first.split(".").map(BigInt);
  const b = last.split(".").map(BigInt);
  for (const [index, item] of a.entries()) {
    const other = b[index];
    if (other !== undefined && other !== item) return item < other ? -1 : 1;
  }
  return 0;
}

export function parseRegister(value: unknown): Register {
  if (!validate(value)) throw new Error(`Invalid schema deprecation register: ${JSON.stringify(validate.errors)}`);
  const seen = new Set<string>();
  for (const entry of value.entries) {
    const key = `${entry.schema}#${entry.pointer}`;
    if (seen.has(key)) throw new Error(`Duplicate deprecation entry for ${key}.`);
    seen.add(key);
    if (compareVersions(entry.announcedIn, entry.removeIn) >= 0) {
      throw new Error(`Removal version for ${key} must follow its announcement version.`);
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
