import { readFileSync, writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { purlIdentity } from "../../src/purl.js";
import type { DraftRegistry } from "../importers/types.js";
import { readCandidates, type Tracked, type Observation } from "./apply.js";

// A missing draft alone says nothing about whether this identity was checked.
export function observe(
  {
    importer,
    observedAt,
    rules,
    observedPurls,
    notes,
  }: Pick<DraftRegistry, "importer" | "observedAt" | "rules" | "observedPurls" | "notes">,
  rows: Tracked[],
): Observation {
  const drafted = new Set(rules.map((rule) => purlIdentity(rule.purl)));
  const seen = new Set(observedPurls?.map((purl) => purlIdentity(purl)));
  const outcomes: Observation["outcomes"] = {};
  for (const { purl, name, importer: id } of rows) {
    if (id !== importer) continue;
    if (drafted.has(purl)) outcomes[purl] = "drafted";
    else if (seen.has(purl)) outcomes[purl] = "no-event";
    else if (
      notes.some(
        (note) =>
          note.startsWith("Skipped " + name + ":") ||
          note.startsWith(name + " was not found on Maven Central.") ||
          note.startsWith(name + " was skipped:"),
      )
    )
      outcomes[purl] = "failed";
  }
  return { importer, observedAt, outcomes };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const result = observe(JSON.parse(readFileSync(process.argv[2]!, "utf8")), readCandidates());
  writeFileSync("gap-outcomes.json", JSON.stringify(result) + "\n");
}
