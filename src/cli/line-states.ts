import { readFileSync } from "node:fs";
import { supportContextIdentity } from "../check-core.js";
import { isCpeInput, resolveCpe } from "../cpe.js";
import { openLineIndex } from "../line-index.js";
import type { ReleaseLineState } from "../line-states.js";

/** The line states of the given components, read from a local line index file. */
export async function readLineStates(file: string, subjects: readonly string[]): Promise<ReleaseLineState[]> {
  const index = await openLineIndex(readFileSync(file));
  const identities = new Set<string>();
  for (const subject of subjects) {
    try {
      const identity = supportContextIdentity(subject, isCpeInput(subject) ? resolveCpe(subject) : undefined);
      if (identity) identities.add(identity);
    } catch {
      // The check reports an invalid component; it has no line state.
    }
  }
  const rows: ReleaseLineState[] = [];
  // One at a time: each lookup inflates a block.
  for (const identity of identities) rows.push(...(await index.lookup(identity)));
  return rows;
}
