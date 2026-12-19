import { readFileSync } from "node:fs";
import { parsePurl } from "../../src/purl.js";
import { downloadBatches, rankDownloads, NPM_SELECTION, type NpmSelection } from "../importers/selection/npm-top.js";
import { packagistDownloads } from "../importers/packagist-list.js";
import { nugetDownloads } from "../importers/nuget-catalog.js";
import type { ImporterContext } from "../importers/types.js";
import type { Discovery } from "./collect.js";
import { candidateName } from "./route.js";

export async function downloadCounts(gaps: Discovery[], context: ImporterContext) {
  const npm = JSON.parse(readFileSync(NPM_SELECTION, "utf8")) as NpmSelection;
  const nuget = JSON.parse(readFileSync("tools/importers/selection/nuget-top.json", "utf8")) as {
    packages: { id: string; totalDownloads: number }[];
  };
  const pinned = new Map(npm.packages.map((p) => [p.name, p.weeklyDownloads]));
  const totals = new Map(nuget.packages.map((p) => [p.id.toLowerCase(), p.totalDownloads]));
  const counts = new Map<string, number>();
  const missing = new Map<string, string>();
  const jobs: (() => Promise<void>)[] = [];
  for (const { purl } of gaps) {
    const name = candidateName(purl);
    if (!name) continue;
    const { type } = parsePurl(purl);
    if (type === "npm") {
      const value = pinned.get(name);
      if (value === undefined) missing.set(name, purl);
      else counts.set(purl, value);
    }
    if (type === "nuget" || type === "composer")
      jobs.push(async () => {
        const value =
          type === "nuget"
            ? (totals.get(name.toLowerCase()) ?? (await nugetDownloads(context, name)))
            : await packagistDownloads(context, name);
        if (value !== undefined) counts.set(purl, value);
      });
  }
  const { start, end } = npm.window;
  // Rotate the starting point so individually queried scopes also get a turn.
  const batches = downloadBatches([...missing.keys()]);
  const offset = batches.length ? (Math.floor(context.now.getTime() / 604800000) * 200) % batches.length : 0;
  let limited = false;
  for (const names of [...batches.slice(offset), ...batches.slice(0, offset)].slice(0, 200))
    jobs.push(async () => {
      if (limited) return;
      const body = await context.fetchText(`https://api.npmjs.org/downloads/point/${start}:${end}/${names.join(",")}`, {
        redirect: "error",
      });
      const result = rankDownloads([{ names, body }], 0);
      if (result.window && (result.window.start !== start || result.window.end !== end))
        throw new Error("Wrong npm week");
      for (const row of result.packages) counts.set(missing.get(row.name)!, row.weeklyDownloads);
    });
  let failed = 0;
  await Promise.all(
    Array.from({ length: 6 }, async () => {
      for (let job = jobs.shift(); job; job = jobs.shift()) {
        try {
          await job();
        } catch (error) {
          if (error instanceof Error && error.message.includes("HTTP 429")) limited = true;
          if (!failed++) console.warn("Download counts unavailable", error);
        }
      }
    }),
  );
  console.log({ failed, measured: counts.size });
  return counts;
}
