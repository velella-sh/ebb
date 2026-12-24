import { copyFileSync, existsSync, mkdirSync, writeFileSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { purlToApiPath } from "../../src/api.js";
import { canonicalByLegacy } from "../importers/canonical.js";

/** Per-purl outputs that sit under the same relative path as the component document. */
const SIBLING_ROOTS: ReadonlyArray<readonly [prefix: string, extension: string]> = [
  ["calendar/", ".ics"],
  ["cards/", ".svg"],
  ["cle/", ".json"],
  ["openeox/", ".json"],
  ["renovate/", ".json"],
];

const swapExtension = (path: string, extension: string) => path.replace(/\.json$/u, extension);

/**
 * Keeps every published legacy per-purl path. For each migrated identity the legacy component document is a copy
 * of the canonical one with a `canonical` pointer, and the feeds, cards and interchange files are plain copies.
 * Returns the legacy paths that were written.
 */
export async function writeLegacyPaths(outDir: string, baseUrl: string): Promise<string[]> {
  const written: string[] = [];
  for (const [legacy, canonical] of canonicalByLegacy()) {
    const canonicalPath = purlToApiPath(canonical);
    const legacyPath = purlToApiPath(legacy);
    const source = join(outDir, canonicalPath);
    if (!existsSync(source)) continue;

    const document = JSON.parse(await readFile(source, "utf8")) as Record<string, unknown>;
    const target = join(outDir, legacyPath);
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(
      target,
      JSON.stringify(
        { ...document, canonical: { purl: canonical, path: canonicalPath, url: `${baseUrl}/${canonicalPath}` } },
        null,
        2,
      ),
      "utf8",
    );
    written.push(legacyPath);

    for (const [prefix, extension] of SIBLING_ROOTS) {
      const from = join(outDir, prefix, swapExtension(canonicalPath, extension));
      if (!existsSync(from)) continue;
      const to = join(outDir, prefix, swapExtension(legacyPath, extension));
      mkdirSync(dirname(to), { recursive: true });
      copyFileSync(from, to);
      written.push(`${prefix}${swapExtension(legacyPath, extension)}`);
    }
  }
  return written;
}
