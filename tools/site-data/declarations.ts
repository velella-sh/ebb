import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { purlToApiPath } from "../../src/api.js";
import type { DeclaredIndexEntry } from "../importers/declared-index.js";

/** Count repositories because one maintainer project may publish several packages. */
export function declarationCounts(entries: readonly DeclaredIndexEntry[]) {
  const projects = new Set(
    entries
      .filter(({ validation }) => validation === "valid")
      .map(({ source }) => new URL(source).pathname.split("/").slice(1, 3).join("/").toLowerCase()),
  );
  return {
    reviewed: projects.size,
    external: [...projects].filter((project) => !project.startsWith("velella-sh/")).length,
  };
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
      `Reviewed projects: **${reviewed}**. Outside Velella: **${external}**.\n`,
    ),
  ]);
}
