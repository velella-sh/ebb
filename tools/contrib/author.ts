import { git } from "../safety/git.js";

export const week = 7 * 86400000;
type Contribution = {
  sha: string;
  at: number;
  author: number;
  ids: string[];
  number?: number;
  inspection?: number;
  verification?: number;
  issue?: number;
  product?: boolean;
  outside?: boolean;
};
export function ledger() {
  const merged: Contribution[] = [];
  const reverted = new Map<string, number>();
  for (const line of git([
    "log",
    "--first-parent",
    "--format=%H %ct %(trailers:key=Ebb-Contribution,valueonly,separator=%x2C)|%(trailers:key=Ebb-Data-Rollback,valueonly,separator=%x2C)",
  ]).split("\n")) {
    const [record, rollback] = line.split("|");
    const [sha, time, encoded] = record!.split(" ");
    const at = Number(time) * 1000;
    if (rollback) reverted.set(rollback, at);
    if (encoded) {
      const record = JSON.parse(Buffer.from(encoded, "base64").toString());
      merged.push({ ...record, sha: sha!, at });
    }
  }
  return { merged, reverted };
}

export function remaining(
  author: number,
  now: number,
  { merged, reverted }: ReturnType<typeof ledger>,
  failed: Set<string>,
) {
  const own = merged.filter((row) => row.author === author);
  const used = own.reduce((sum, row) => sum + (row.at > now - week ? row.ids.length : 0), 0);
  const penalty = own.some((row) => reverted.has(row.sha) || row.ids.some((id) => failed.has(id)));
  return Math.max(0, (penalty ? 1 : 5) - used);
}
