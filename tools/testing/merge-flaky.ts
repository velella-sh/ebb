// Combines the flaky-test histories that CI's test shards each derived from the same main history.
import { readFileSync, writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { resolve } from "node:path";

type History = Record<string, unknown>;

export function mergeFlakes(base: History, shards: History[]) {
  const merged: History = {};
  for (const id of new Set([base, ...shards].flatMap((history) => Object.keys(history)))) {
    // Only the shard that ran a test can retire or update it; the others carry the base entry unchanged.
    if (id in base && shards.some((shard) => !(id in shard))) continue;
    const changed = shards.find((shard) => id in shard && JSON.stringify(shard[id]) !== JSON.stringify(base[id]));
    merged[id] = changed ? changed[id] : base[id];
  }
  return merged;
}

// Usage: merge-flaky.ts <output> <shard directory>..., each holding base.json and the shard's flaky.json.
if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  const [output, ...directories] = process.argv.slice(2);
  if (!output || !directories.length) throw new Error("Usage: merge-flaky.ts <output> <shard directory>...");
  const read = (path: string) => {
    const history = JSON.parse(readFileSync(path, "utf8")) as History;
    for (const key of ["schemaVersion", "measuredAt", "commit"]) delete history[key];
    return history;
  };
  const merged = mergeFlakes(
    read(`${directories[0]}/base.json`),
    directories.map((directory) => read(`${directory}/flaky.json`)),
  );
  writeFileSync(output, `${JSON.stringify(merged, null, 2)}\n`);
}

// CI gate demo: TypeScript only.
