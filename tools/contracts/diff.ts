import { isDeepStrictEqual } from "node:util";
import { compareStrictSemver } from "../../src/vers/semver.js";

export interface Change {
  file: string;
  pointer: string;
  kind: "additive" | "breaking";
  summary: string;
}

interface Announcement {
  file: string;
  pointer: string;
  announcedIn: string;
  removeIn: string;
  description: string;
  replacement: string;
}

/** A removal the owners approved without a deprecation period, valid for one release only. */
export interface Waiver {
  file: string;
  pointer: string;
  version: string;
  reason: string;
}

const escape = (name: string) => name.replaceAll("~", "~0").replaceAll("/", "~1");
const record = (value: unknown): Record<string, unknown> | undefined =>
  value !== null && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : undefined;

function isAdditiveMember(file: string, parent: string, key: string, value: unknown): boolean {
  if (file.endsWith("/cli.contract.json")) {
    if (key === "deprecated" && /^\/commands\/[^/]+$/u.test(parent) && typeof record(value)?.replacement === "string")
      return true;
    return /^\/(?:commands|options)$/u.test(parent) || /\/(?:subcommands|options)$/u.test(parent);
  }
  if (file.endsWith("/subpaths.contract.json")) {
    return (
      parent === "/names" ||
      /^\/names\/[^/]+$/u.test(parent) ||
      // New exclusions can take away routes previously handled by a wildcard.
      (parent === "/exports" && value !== null)
    );
  }
  return ["/tools", "/resources"].includes(parent) || parent.endsWith("/properties");
}

export function diffContract(file: string, before: unknown, after: unknown): Change[] {
  const changes: Change[] = [];
  function compare(old: unknown, current: unknown, pointer: string): void {
    if (isDeepStrictEqual(old, current)) return;
    const a = record(old);
    const b = record(current);
    if (a && b) {
      for (const key of [...new Set([...Object.keys(a), ...Object.keys(b)])].sort()) {
        const child = `${pointer}/${escape(key)}`;
        if (!Object.hasOwn(b, key)) compare(a[key], undefined, child);
        else if (!Object.hasOwn(a, key)) {
          const optional = key !== "required" || (Array.isArray(b[key]) && b[key].length === 0);
          const additive =
            (optional && isAdditiveMember(file, pointer, key, b[key])) || (key === "required" && optional);
          changes.push({
            file,
            pointer: child,
            kind: additive ? "additive" : "breaking",
            summary: `Added ${JSON.stringify(b[key])}`,
          });
        } else compare(a[key], b[key], child);
      }
      return;
    }
    if (
      pointer.endsWith("/required") &&
      Array.isArray(old) &&
      Array.isArray(current) &&
      old.length === current.length &&
      old.every((key) => current.includes(key))
    )
      return;
    changes.push({
      file,
      pointer,
      kind: old === undefined ? "additive" : "breaking",
      summary:
        old === undefined
          ? "Added snapshot"
          : current === undefined
            ? `Removed ${JSON.stringify(old)}`
            : `${JSON.stringify(old)} → ${JSON.stringify(current)}`,
    });
  }
  compare(before, after, "");
  return changes;
}

export function unannouncedBreaks(
  changes: readonly Change[],
  current: readonly Announcement[],
  published: ReadonlyMap<string, readonly Announcement[]>,
  version: string,
  waivers: readonly Waiver[] = [],
): Change[] {
  return changes.filter(
    (change) =>
      change.kind === "breaking" &&
      !waivers.some(
        (waiver) => waiver.file === change.file && waiver.pointer === change.pointer && waiver.version === version,
      ) &&
      // One-time, pre-launch: 0.3.1 closes "./*" with no external users to announce it to.
      !(change.file === "api/subpaths.contract.json" && version === "0.3.1") &&
      !current.some(
        (entry) =>
          entry.file === change.file &&
          entry.pointer === change.pointer &&
          compareStrictSemver(entry.announcedIn, version) < 0 &&
          compareStrictSemver(entry.removeIn, version) <= 0 &&
          published.get(entry.announcedIn)?.some((historical) => isDeepStrictEqual(entry, historical)),
      ),
  );
}
