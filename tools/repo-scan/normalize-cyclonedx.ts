// Syft can regenerate the document serial, timestamp and package IDs for the same inventory.
import { readFileSync } from "node:fs";
import { isMain } from "../process/exec.ts";

type Json = Record<string, any>;

const rank = (value: unknown) =>
  value === null || value === undefined
    ? 0
    : value === false
      ? 1
      : value === true
        ? 2
        : typeof value === "number"
          ? 3
          : typeof value === "string"
            ? 4
            : Array.isArray(value)
              ? 5
              : 6;

/** jq's total order, so pinned digests from earlier scans stay reproducible. */
function compare(a: any, b: any): number {
  const kind = rank(a) - rank(b);
  if (kind) return kind;
  if (rank(a) < 3) return 0;
  if (typeof a === "number") return a - b;
  if (typeof a === "string") return Buffer.compare(Buffer.from(a), Buffer.from(b));
  if (Array.isArray(a)) {
    for (let index = 0; index < Math.min(a.length, b.length); index++) {
      const result = compare(a[index], b[index]);
      if (result) return result;
    }
    return a.length - b.length;
  }
  const keys = Object.keys(a).sort(compare);
  const other = Object.keys(b).sort(compare);
  return (
    compare(keys, other) ||
    compare(
      keys.map((key) => a[key]),
      other.map((key) => b[key]),
    )
  );
}

export function sortKeys(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortKeys);
  if (value === null || typeof value !== "object") return value;
  return Object.fromEntries(
    Object.keys(value)
      .sort(compare)
      .map((key) => [key, sortKeys((value as Json)[key])]),
  );
}

export function normalize(document: Json, root: string): Json {
  const result = structuredClone(document);
  delete result.serialNumber;
  if (result.metadata) delete result.metadata.timestamp;
  const rootRef = result.metadata?.component?.["bom-ref"] ?? null;
  const key = ({ "bom-ref": ref, ...rest }: Json) => [rest.purl, rest.name, rest.version, rest];
  const components: Json[] = [...(result.components ?? [])].sort((a, b) => compare(key(a), key(b)));
  const refs = new Map<string, string>();
  components.forEach((component, index) => {
    if (typeof component["bom-ref"] === "string") refs.set(component["bom-ref"], `component-${index + 1}`);
  });
  if (rootRef !== null) {
    refs.set(rootRef, root);
    result.metadata.component["bom-ref"] = root;
  }
  const stable = (ref: string) => refs.get(ref) ?? ref;
  result.components = components.map((component) =>
    "bom-ref" in component ? { ...component, "bom-ref": stable(component["bom-ref"]) } : component,
  );
  if ("dependencies" in result) {
    result.dependencies = (result.dependencies as Json[])
      .map((dependency) => {
        const next: Json = { ...dependency, ref: stable(dependency.ref) };
        for (const field of ["dependsOn", "provides"]) {
          if (field in next) next[field] = next[field].map(stable).sort(compare);
        }
        return next;
      })
      .sort((a, b) => compare(a.ref, b.ref));
  }
  return sortKeys(result) as Json;
}

if (isMain(import.meta.url)) {
  const [root] = process.argv.slice(2);
  console.log(JSON.stringify(normalize(JSON.parse(readFileSync(0, "utf8")), root!), null, 2));
}
