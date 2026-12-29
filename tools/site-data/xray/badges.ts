// Write the static dependency tree badge of every package in the X-ray data. docs/tree-badge.md defines the number.
// Usage: node dist/tools/site-data/xray/badges.js <xray.bin> <static API directory>
import { existsSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { gunzipSync } from "node:zlib";
import { dependencyPurl } from "../../../src/dependency-tree.js";
import type { EndpointBadge } from "../../docs/badges.js";
import { renderBadge } from "../../docs/declared-badge.js";
import { isMain } from "../../process/exec.js";
import { STATES, type XrayData } from "./data.js";

const OLD = STATES.indexOf("superseded");

const badge = (message: string, color: string): EndpointBadge => ({
  schemaVersion: 1,
  label: "dependencies on old lines",
  message,
  color,
});

/** Each package's badge. Data that does not record partial trees gives none, so no count looks complete by mistake. */
export function* treeBadges({ asOf, names, releases, roots, partial }: XrayData): Generator<[string, EndpointBadge]> {
  if (!partial) return;
  const missing = new Set(partial);
  for (const top of roots) {
    const name = names[releases[top]![0]]!;
    if (!dependencyPurl("npm", name) || name === "." || name === "..") continue;
    const seen = new Set([top]);
    let old = 0;
    let incomplete = false;
    for (const release of seen) {
      const [, , state, unknown, ...children] = releases[release]!;
      if (release !== top && state === OLD) old++;
      if (unknown || missing.has(release)) incomplete = true;
      for (const child of children) seen.add(child);
    }
    const count = incomplete ? (old ? `at least ${old}` : "unknown") : `${old} of ${seen.size - 1}`;
    yield [name, badge(`${count} · ${asOf}`, old ? "85481D" : incomplete ? "49594F" : "3F6E66")];
  }
}

/** Returns the number of package badges. The site's data file is absent or empty until a crawl has run. */
export async function writeTreeBadges(dataFile: string, outDir: string): Promise<number> {
  const root = join(outDir, "badges", "tree");
  const write = async (path: string, value: EndpointBadge, name: string) => {
    const file = join(root, `${path}.svg`);
    await mkdir(dirname(file), { recursive: true });
    await writeFile(file, renderBadge(value, `${name}${value.label}: ${value.message}`));
  };
  await write("unknown", badge("unknown", "49594F"), "");

  const bytes = existsSync(dataFile) ? await readFile(dataFile) : undefined;
  if (!bytes?.length) return 0;
  let count = 0;
  for (const [name, value] of treeBadges(JSON.parse(gunzipSync(bytes).toString()) as XrayData)) {
    await write(`npm/${name}`, value, `${name} · `);
    count++;
  }
  return count;
}

if (isMain(import.meta.url)) {
  const [dataFile, outDir] = process.argv.slice(2);
  if (!dataFile || !outDir) throw new Error("Usage: badges <xray.bin> <static API directory>");
  console.log(`${await writeTreeBadges(dataFile, outDir)} dependency tree badges`);
}
