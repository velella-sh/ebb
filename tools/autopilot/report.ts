export function counts() {
  return { labels: 0, replies: 0, duplicates: 0, warnings: 0, staleClosed: 0, branchesUpdated: 0 };
}
export type Counts = ReturnType<typeof counts>;
export function weekly(week: string, runs: Counts[]) {
  const totals = counts();
  for (const run of runs)
    for (const key of Object.keys(totals) as (keyof Counts)[]) {
      if (!Number.isSafeInteger(run[key]) || run[key] < 0) throw Error("Invalid action count");
      totals[key] += run[key];
    }
  return { weekStartingUTC: week, ...totals };
}
