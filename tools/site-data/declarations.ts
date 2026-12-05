import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { purlToApiPath } from "../../src/api.js";
import type { DeclaredIndexEntry } from "../importers/declared-index.js";

/** Count repositories because one maintainer project may publish several packages. */
export function declarationCounts(entries: readonly DeclaredIndexEntry[]) {
  const reviewed = new Set<string>();
  const external = new Set<string>();
  for (const { component, source, validation } of entries) {
    if (validation !== "valid") continue;
    const project = new URL(source).pathname.split("/").slice(1, 3).join("/").toLowerCase();
    reviewed.add(project);
    if (!project.startsWith("velella-sh/") && !component.startsWith("pkg:npm/%40velella/")) external.add(project);
  }
  return { reviewed: reviewed.size, external: external.size };
}

export async function writeDeclarationDirectory(
  out: string,
  entries: readonly DeclaredIndexEntry[],
  dataVersion: string,
) {
  const rows = entries
    .filter(({ validation }) => validation === "valid")
    .map(({ component, source }) => ({
      component,
      source,
      dataVersion,
      badge: `/api/v1/badges/declared/${purlToApiPath(component).replace(/\.json$/u, ".svg")}`,
    }));
  const { reviewed, external } = declarationCounts(entries);
  await Promise.all([
    writeFile(join(out, "declarations.json"), `${JSON.stringify(rows, null, 2)}\n`),
    writeFile(
      join(out, "declarations-count.md"),
      `The directory lists **${reviewed}** reviewed projects, including **${external}** outside Velella.\n`,
    ),
  ]);
}
