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
  failedRuns: 3,
  cleanDryRuns: 2,
} as const;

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
  function sorted<T extends { id: string }>(rules: T[], kind: (typeof changeKinds)[number]): T[] {
    const order = [...rules].sort((a, b) => a.id.localeCompare(b.id, "en"));
    const cursor = after[kind];
    const next = cursor === undefined ? 0 : order.findIndex(({ id }) => id.localeCompare(cursor, "en") > 0);
    const start = Math.max(0, next);
    return [...order.slice(start), ...order.slice(0, start)].slice(0, limitFor(kind, registrySize));
  }
  const batch = {
    added: sorted(diff.added, "added"),
    changed: sorted(diff.changed, "changed"),
    removed: sorted(diff.removed, "removed"),
  };
  const claims = diff.supportContext;
  const claimBatch = claims
    ? {
        added: sorted([...claims.added], "added"),
        changed: sorted(
          claims.changed.map((item) => item.after),
          "changed",
        ),
      }
    : undefined;
  return {
    batch,
    ...(claimBatch && { supportContext: claimBatch }),
    carried: {
      added: diff.added.length + (claims?.added.length ?? 0) - batch.added.length - (claimBatch?.added.length ?? 0),
      changed:
        diff.changed.length + (claims?.changed.length ?? 0) - batch.changed.length - (claimBatch?.changed.length ?? 0),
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
