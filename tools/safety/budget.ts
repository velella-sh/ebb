import type { SupportContextClaim } from "../../src/support-context.js";
import type { DraftDiff } from "../importers/diff.js";

export const policy = {
  version: 1,
  budget: {
    added: { count: 10, share: 0.05 },
    changed: { count: 5, share: 0.03 },
    removed: { count: 2, share: 0.01 },
  },
  publisherPackages: 5,
  eventShare: 0.2,
  // Rejected drafts are never published; this many of them do not make a healthy source unclean.
  failedDrafts: 10,
  failedRuns: 3,
  cleanDryRuns: 2,
} as const;

/** A batch where nothing passed points at the source or the pipeline, not at a few drafts. */
export function cleanBatch(rejected: number, promoted: number): boolean {
  return rejected === 0 || (rejected <= policy.failedDrafts && promoted > 0);
}

export const changeKinds = ["added", "changed", "removed"] as const;

export function limitFor(kind: (typeof changeKinds)[number], size: number): number {
  const { count, share } = policy.budget[kind];
  // Small registries can still make progress one rule at a time.
  return Math.min(count, Math.max(1, Math.floor(size * share)));
}

export function budget(
  diff: DraftDiff,
  registrySize: number,
  after: Partial<Record<(typeof changeKinds)[number], string>> = {},
) {
  function sorted<T extends { id: string }>(items: T[], kind: (typeof changeKinds)[number], limit: number): T[] {
    const order = [...items].sort((a, b) => a.id.localeCompare(b.id, "en"));
    const cursor = after[kind];
    const next = cursor === undefined ? 0 : order.findIndex(({ id }) => id.localeCompare(cursor, "en") > 0);
    const start = Math.max(0, next);
    return [...order.slice(start), ...order.slice(0, start)].slice(0, limit);
  }
  type Added = { id: string; rule?: DraftDiff["added"][number]; claim?: SupportContextClaim };
  type Changed = { id: string; entry?: DraftDiff["changed"][number]; claim?: SupportContextClaim };
  const added = sorted<Added>(
    [
      ...diff.added.map((rule): Added => ({ id: rule.id, rule })),
      ...(diff.supportContext?.added ?? []).map((claim): Added => ({ id: claim.id, claim })),
    ],
    "added",
    limitFor("added", registrySize),
  );
  const changed = sorted<Changed>(
    [
      ...diff.changed.map((entry): Changed => ({ id: entry.id, entry })),
      ...(diff.supportContext?.changed ?? []).map((item): Changed => ({ id: item.id, claim: item.after })),
    ],
    "changed",
    limitFor("changed", registrySize),
  );
  const batch = {
    added: added.flatMap((item) => (item.rule ? [item.rule] : [])),
    changed: changed.flatMap((item) => (item.entry ? [item.entry] : [])),
    removed: sorted(diff.removed, "removed", limitFor("removed", registrySize)),
  };
  const claims = diff.supportContext
    ? {
        added: added.flatMap((item) => (item.claim ? [item.claim] : [])),
        changed: changed.flatMap((item) => (item.claim ? [item.claim] : [])),
      }
    : undefined;
  return {
    batch,
    ...(claims && { supportContext: claims }),
    carried: {
      added:
        diff.added.length + (diff.supportContext?.added.length ?? 0) - batch.added.length - (claims?.added.length ?? 0),
      changed:
        diff.changed.length +
        (diff.supportContext?.changed.length ?? 0) -
        batch.changed.length -
        (claims?.changed.length ?? 0),
      removed: diff.removed.length - batch.removed.length,
    },
  };
}

/** Test the actual candidate, then defer the last successful change until it fits. */
export async function fitPackageBudget<T extends { promoted: string[] }>(
  ids: readonly string[],
  promote: (ids: readonly string[]) => Promise<T>,
  packageErrors: (candidate: T) => Promise<readonly string[]>,
) {
  let selected = [...ids].sort((a, b) => a.localeCompare(b, "en"));
  let candidate = await promote(selected);
  const carried: string[] = [];
  let reasons: readonly string[] = [];
  while (candidate.promoted.length) {
    const errors = await packageErrors(candidate);
    if (!errors.length) break;
    reasons = errors;
    const promoted = new Set(candidate.promoted);
    const last = selected.filter((id) => promoted.has(id)).at(-1);
    if (!last) throw new Error("Package budget measured an unexpected promotion");
    carried.unshift(last);
    selected = selected.filter((id) => id !== last);
    candidate = await promote(selected);
  }
  return { candidate, carried, reasons };
}
