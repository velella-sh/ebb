import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { purlToApiPath } from "../../src/api.js";
import type { DeclaredIndexEntry } from "../importers/declared-index.js";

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
  await writeFile(join(out, "declarations.json"), `${JSON.stringify(rows, null, 2)}\n`);
}
