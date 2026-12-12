import { readFile } from "node:fs/promises";
import type { RegistryV2Rule } from "../../src/registry.js";
import type { DraftRegistry } from "./types.js";

export function sameClaim(rule: RegistryV2Rule, draft: Pick<RegistryV2Rule, "purl" | "vers" | "event" | "deadline">) {
  return (
    draft.purl === rule.purl &&
    draft.vers === rule.vers &&
    draft.event === rule.event &&
    draft.deadline === rule.deadline
  );
}

/** A transfer must leave the entire claim and its editorial fields intact. */
export function adoptRule(rule: RegistryV2Rule, draft: RegistryV2Rule, importer: string) {
  if (
    rule.provenance.method !== "manual" ||
    draft.provenance.importer !== importer ||
    rule.ecosystem !== draft.ecosystem ||
    !sameClaim(rule, draft)
  )
    return undefined;
  return {
    ...structuredClone(rule),
    provenance: { ...structuredClone(rule.provenance), method: "imported" as const, importer },
  };
}

export const MANUAL_AUDIT = "metrics/vendor-feeds/manual.json";

export interface Ownership {
  id: string;
  draftId: string;
  importer: string;
}

/** Give subsequent drafts the incumbent ID and retain its editorial guidance. */
export function alignAdoptedDrafts(
  drafts: DraftRegistry,
  rules: readonly RegistryV2Rule[],
  ownership: readonly Ownership[],
): DraftRegistry {
  const incumbents = new Map(rules.map((rule) => [rule.id, rule]));
  const adopted = new Map(
    ownership.filter(({ importer }) => importer === drafts.importer).map((row) => [row.draftId, row.id]),
  );
  return {
    ...drafts,
    rules: drafts.rules.map((draft) => {
      const current = incumbents.get(adopted.get(draft.id) ?? "");
      if (!current || current.provenance.importer !== drafts.importer) return draft;
      if (current.purl !== draft.purl || current.vers !== draft.vers)
        throw new Error(`Adopted rule ${current.id} changed its component or range.`);
      if (sameClaim(current, draft)) return { ...draft, ...current };
      const amended = { ...draft, id: current.id };
      for (const field of ["replacement", "replacements", "migration", "usage"] as const) {
        delete amended[field];
      }
      return {
        ...amended,
        ...(current.replacement && { replacement: current.replacement }),
        ...(current.replacements && { replacements: current.replacements }),
        ...(current.migration && { migration: current.migration }),
        ...(current.usage && { usage: current.usage }),
      };
    }),
  };
}

export async function readOwnership(root = "."): Promise<Ownership[]> {
  return readFile(`${root}/${MANUAL_AUDIT}`, "utf8").then(
    (body) => (JSON.parse(body) as { adopted: Ownership[] }).adopted,
    (error: NodeJS.ErrnoException) => {
      if (error.code !== "ENOENT") throw error;
      return [];
    },
  );
}
