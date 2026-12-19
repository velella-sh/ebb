import { readFile, writeFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import { REGISTRY_V2_SCHEMA_VERSION } from "../../src/registry.js";
import { registryRules } from "../rules/rule-cases.js";
import { readDeclarationIndex } from "./declared-index.js";
import type { DeclaredIndexEntry } from "./declared-index.js";
import { diffDrafts, hasChanges, loadAcknowledged } from "./diff.js";
import type { DraftRegistry } from "./types.js";

export function changedDeclarationEntries(
  candidates: readonly DeclaredIndexEntry[],
  reviewed: readonly DeclaredIndexEntry[],
) {
  const existing = new Map(reviewed.map((entry) => [entry.component, entry]));
  return candidates.filter(({ component, source, form, validation, nextEnd, absent }) => {
    const prior = existing.get(component);
    return (
      prior?.source !== source ||
      prior.form !== form ||
      prior.validation !== validation ||
      prior.nextEnd !== nextEnd ||
      prior.absent?.commit !== absent?.commit
    );
  });
}

async function main(draftFile?: string, bodyFile?: string) {
  if (!draftFile || !bodyFile) throw new Error("Usage: declared-review <drafts.json> <body.md>");
  const root = process.cwd();
  const [drafts, reviewed, rules, acknowledged] = await Promise.all([
    readFile(draftFile, "utf8").then((raw) => JSON.parse(raw) as DraftRegistry),
    readDeclarationIndex(root),
    registryRules(root),
    loadAcknowledged(),
  ]);
  if (drafts.importer !== "declared") throw new Error("Expected drafts from the declaration importer.");
  const entries = changedDeclarationEntries(drafts.declarationEntries ?? [], reviewed);
  const diff = diffDrafts(
    drafts,
    {
      schemaVersion: REGISTRY_V2_SCHEMA_VERSION,
      ecosystem: drafts.ecosystem,
      rules: rules
        .filter(({ provenance }) => provenance.importer === drafts.importer)
        .map((rule) => ({ ...rule, ecosystem: drafts.ecosystem })),
    },
    acknowledged,
  );
  if (entries.length === 0 && !hasChanges(diff)) return;
  // This is the change log for the run summary. Nothing waits on it: rules reach the registry through the gates.
  await writeFile(
    bodyFile,
    [
      "### Declaration changes in this run",
      "",
      `- Declarations with a new or changed entry: ${entries.length}`,
      `- Rules added, changed or no longer drafted: ${diff.added.length}, ${diff.changed.length}, ${diff.removed.length}`,
      ...entries.map(({ component, source }) => `  - ${component}: ${source}`),
      "",
    ].join("\n"),
  );
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  main(process.argv[2], process.argv[3]).catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  });
}
