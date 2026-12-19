import { readFileSync, writeFileSync } from "node:fs";
import { renderPromotion } from "../importers/promote.js";
import { writeMachineTrails } from "../rule-checks/machine/backfill.js";
import { changedFiles, git } from "../safety/git.js";
import { ledger } from "./author.js";
const sha = process.env.MERGED!;
const row = ledger().merged.find((r) => r.sha === sha);
if (!row) throw Error("Missing verified merge");
const today = new Date(row.at).toISOString().slice(0, 10);
for (const path of changedFiles(sha + "^", sha)) {
  if (
    !/^registry\/[a-z0-9-]+\.json$/.test(path) ||
    git(["rev-parse", sha + ":" + path]) !== git(["rev-parse", "HEAD:" + path])
  )
    throw Error("Registry moved");
  const original = readFileSync(path, "utf8");
  const registry = JSON.parse(original);
  for (const rule of registry.rules)
    if (row.ids.includes(rule.id)) {
      rule.provenance.method = "imported";
      rule.provenance.importer = "contrib";
      rule.provenance.importerVersion = "1";
    }
  writeFileSync(path, renderPromotion(original, registry, row.ids));
}
const { failures } = await writeMachineTrails(".", { today, ids: row.ids, write: true, existingIds: new Set(row.ids) });
if (Object.keys(failures).length) throw Error("Provenance replay failed");
