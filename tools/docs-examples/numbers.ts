import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { markdownFiles, parseBlocks } from "./inventory.js";

const countPattern = /\b([\d,]+)\s+(reviewed rules|rules|registry files)\b/gi;
const snapshotPattern =
  /\b20\d{2}[-.]\d{2}[-.]\d{2}\b|\bdata (?:version|release) v?\d+\.\d+\.\d+\b|\[(?:[\w -]+)\]\([^)]*\/tree\/[\da-f]{7,40}\/registry\)/i;

export interface Counts {
  rules: number;
  "reviewed rules": number;
  "registry files": number;
}

export function registryCounts(root: string): Counts {
  const counts: Counts = { rules: 0, "reviewed rules": 0, "registry files": 0 };
  for (const file of readdirSync(join(root, "registry"))) {
    if (!file.endsWith(".json")) continue;
    const registry = JSON.parse(readFileSync(join(root, "registry", file), "utf8")) as {
      schemaVersion?: string;
      rules: { provenance?: { reviewedAt?: string } }[];
    };
    if (registry.schemaVersion !== "ebb.registry.v2") continue;
    counts["registry files"]++;
    counts.rules += registry.rules.length;
    counts["reviewed rules"] += registry.rules.filter((rule) => rule.provenance?.reviewedAt).length;
  }
  return counts;
}

export function countErrors(file: string, value: string, counts: Counts): string[] {
  const codeLines = new Set<number>();
  for (const block of parseBlocks(file, value)) {
    const end = block.line + block.code.split("\n").length + 1;
    for (let line = block.line; line <= end; line++) codeLines.add(line);
  }

  const errors: string[] = [];
  let releaseHeading = false;
  let coverageSnapshot = false;
  for (const [index, raw] of value.split(/\r?\n/).entries()) {
    if (codeLines.has(index + 1)) continue;
    if (/^##\s/.test(raw)) releaseHeading = /^## \[\d+\.\d+\.\d+\] - 20\d{2}-\d{2}-\d{2}/.test(raw);
    if (/^Week of .*Reference date .*Signed data/.test(raw)) coverageSnapshot = true;
    if (raw.startsWith("<!-- coverage:end")) coverageSnapshot = false;
    if (releaseHeading || coverageSnapshot || snapshotPattern.test(raw)) continue;
    for (const match of raw.matchAll(countPattern)) {
      const expected = Number(match[1]?.replaceAll(",", ""));
      const kind = match[2]?.toLowerCase() as keyof Counts;
      if (expected !== counts[kind]) {
        errors.push(`${file}:${index + 1}: states ${expected} ${kind}, checkout has ${counts[kind]}`);
      }
    }
  }
  return errors;
}

export function checkNumbers(root: string, readmeOnly = false): string[] {
  const files = readmeOnly ? ["README.md"] : ["README.md", ...markdownFiles(root), "llms.txt", "llms-full.txt"];
  const counts = registryCounts(root);
  return files.flatMap((file) => countErrors(file, readFileSync(join(root, file), "utf8"), counts));
}
