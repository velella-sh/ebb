import { readFile, readdir } from "node:fs/promises";
import { join } from "node:path";
import { validateRegistryV2 } from "../../../src/registry.js";
import type { DraftRegistry } from "../../importers/types.js";

export async function readGateDrafts(root: string) {
  const directory = join(root, "tools/rule-checks/drafts");
  const names = await readdir(directory).catch((error: NodeJS.ErrnoException) => {
    if (error.code === "ENOENT") return [];
    throw error;
  });
  const result = [];
  for (const name of names.filter((file) => file.endsWith(".json")).sort()) {
    const path = join(directory, name);
    try {
      const draft = JSON.parse(await readFile(path, "utf8")) as DraftRegistry;
      if (typeof draft.importer !== "string" || !draft.importer) throw new Error("Missing importer ID");
      const registry = validateRegistryV2({
        schemaVersion: "ebb.registry.v2",
        ecosystem: draft.ecosystem,
        rules: draft.rules,
      });
      for (const rule of registry.rules) result.push({ importer: draft.importer, rule });
    } catch (error) {
      throw new Error(`Invalid gate draft ${name}`, { cause: error });
    }
  }
  return result;
}
