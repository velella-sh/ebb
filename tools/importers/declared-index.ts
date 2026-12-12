import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { Ajv2020 } from "ajv/dist/2020.js";
import { milestoneNames, type Declaration } from "../../src/validate/declaration.js";
import type { PinnedDeclarationSource } from "./declared.js";

export interface DeclaredIndexEntry {
  component: string;
  source: string;
  form: PinnedDeclarationSource["form"];
  checkedAt: string;
  validation: "valid" | "invalid";
  nextEnd: string | null;
  /** The first run that read the project's release and found no declaration. Two runs retire its rules. */
  absent?: { day: string; commit: string };
}

export async function readDeclarationIndex(root: string, indexPath = join(root, "registry", "declared.json")) {
  const [schema, source] = await Promise.all([
    readFile(join(root, "schemas", "declared.v1.schema.json"), "utf8"),
    readFile(indexPath, "utf8"),
  ]);
  const index: unknown = JSON.parse(source);
  const validate = new Ajv2020().compile<{ entries: DeclaredIndexEntry[] }>(JSON.parse(schema));
  if (!validate(index)) throw new Error(`Invalid declarations index: ${JSON.stringify(validate.errors)}`);
  return index.entries;
}

export function declarationIndexEntry(
  declaration: Declaration,
  source: Pick<PinnedDeclarationSource, "url" | "form">,
  checkedAt: string,
): DeclaredIndexEntry {
  const ends = (declaration.lines ?? [])
    .flatMap((line) => milestoneNames.map((name) => line[name]))
    .flatMap((value) => (value === undefined ? [] : [typeof value === "string" ? value : value.date]));
  return {
    component: declaration.component,
    source: source.url,
    form: source.form,
    checkedAt,
    validation: "valid",
    nextEnd: ends.filter((day) => day >= checkedAt).sort()[0] ?? null,
  };
}

export interface Withdrawal {
  component: string;
  /** The first run that found the declaration missing. */
  previous: { day: string; commit: string };
  commit: string;
}

/**
 * Decide what the latest run means for each indexed project. A project is retired only when two runs
 * on different days each read its release successfully and found no declaration. A project the run did
 * not read (a fetch error, a skipped release) keeps its entry and its rules unchanged.
 */
export function planWithdrawals(
  entries: readonly DeclaredIndexEntry[],
  seen: readonly DeclaredIndexEntry[],
  absent: readonly { component: string; commit: string }[],
  day: string,
) {
  const valid = new Map(seen.map((entry) => [entry.component, entry]));
  const missing = new Map(absent.map((entry) => [entry.component, entry.commit]));
  const next = new Map<string, DeclaredIndexEntry>();
  const withdrawals: Withdrawal[] = [];
  for (const entry of entries) {
    const commit = missing.get(entry.component);
    if (commit === undefined) {
      const { absent: _cleared, ...rest } = entry;
      const refreshed = valid.get(entry.component);
      next.set(entry.component, refreshed ?? (entry.absent ? entry : rest));
    } else if (entry.absent && entry.absent.day < day) {
      withdrawals.push({ component: entry.component, previous: entry.absent, commit });
    } else {
      next.set(entry.component, { ...entry, absent: entry.absent ?? { day, commit } });
    }
  }
  for (const entry of seen) if (!next.has(entry.component)) next.set(entry.component, entry);
  return {
    entries: [...next.values()].sort((a, b) => a.component.localeCompare(b.component)),
    withdrawals,
  };
}
