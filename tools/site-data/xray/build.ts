// Build the data file of the dependency X-ray page from one npm registry crawl.
// Usage: node --max-old-space-size=12000 dist/tools/site-data/xray/build.js <directory with npm.jsonl.gz> <out file> [years]
// `years` is how many 1 Januaries before the crawl day to resolve as well; each costs about one more build.
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { gzipSync } from "node:zlib";
import { releaseLineOf } from "../../../src/line-states.js";
import { releaseLines, type PackageRecord } from "../../importers/registry-crawl.js";
import { packedGraph, resolveReleases } from "../../chokepoints/rank.js";
import { isMain } from "../../process/exec.js";
import { readCrawlPackages } from "../../release/build-dependency-graph.js";
import { STATES, type XrayData, type XraySnapshot } from "./data.js";

/** The limit Mizzen puts on one page's tool data. */
const MAX_BYTES = 10 * 1024 * 1024;
const PREFIX = "pkg:npm/";

/** What the registry showed on `asOf`, so no later release or line decides a state. */
function recordAt(record: PackageRecord, asOf: string): PackageRecord {
  const versions = (record.versions ?? []).filter(([, date]) => date === null || date.slice(0, 10) <= asOf);
  const lines = releaseLines(
    "npm",
    versions.map(([version, date, yanked]) => ({ version, date, yanked: yanked === true })),
  );
  return {
    ...record,
    versions,
    lines: Object.fromEntries([...lines].map(([line, version]) => [line, { version, dependencies: null }])),
  };
}

export async function xrayData(
  read: () => ReturnType<typeof readCrawlPackages>,
  asOf: string,
  years = 0,
): Promise<XrayData> {
  const graph = await packedGraph(read);
  const names = new Map<string, number>();

  async function snapshot(day: string): Promise<XraySnapshot> {
    async function* then() {
      for await (const { registry, record } of read()) yield { registry, record: recordAt(record, day) };
    }
    const { tops, releases, states } = await resolveReleases(day === asOf ? read : then, day, graph);
    const ids = [...releases.keys()];
    const index = new Map(ids.map((id, i) => [id, i]));
    const rows = ids.map((id): XraySnapshot["releases"][number] => {
      const { purl, version, dependencies, unknown } = releases.get(id)!;
      const name = decodeURIComponent(purl.slice(PREFIX.length));
      if (!names.has(name)) names.set(name, names.size);
      const line = releaseLineOf(version);
      const state = states.get(purl)?.find((row) => row.line === line)?.state;
      return [
        names.get(name)!,
        version,
        state === "quiet" || state === "superseded" ? STATES.indexOf(state) : 0,
        unknown ? 1 : 0,
        ...dependencies.map((child) => index.get(child)!),
      ];
    });
    return {
      asOf: day,
      releases: rows,
      roots: tops.map((id) => index.get(id)!),
      ...(day === asOf && { partial: ids.flatMap((id, i) => (releases.get(id)!.missing ? [i] : [])) }),
    };
  }

  const today = await snapshot(asOf);
  const past: XraySnapshot[] = [];
  for (let back = years - 1; back >= 0; back--) {
    const day = `${Number(asOf.slice(0, 4)) - back}-01-01`;
    if (day < asOf) past.push(await snapshot(day));
  }
  return { schemaVersion: "ebb.xray.v1", ...today, names: [...names.keys()], ...(past.length && { past }) };
}

/** Gzip the data, leaving out the oldest years when the whole history is over the page's limit. */
export function pack(data: XrayData, limit = MAX_BYTES): Buffer {
  const bytes = gzipSync(JSON.stringify(data), { level: 9 });
  if (bytes.length <= limit) return bytes;
  if (!data.past?.length) throw new Error(`The X-ray data is ${bytes.length} bytes, over ${limit}.`);
  return pack({ ...data, past: data.past.slice(1) }, limit);
}

async function main(directory: string, out: string, years: number) {
  const { run } = JSON.parse(await readFile(join(directory, "state.json"), "utf8")) as { run: string };
  const read = () => readCrawlPackages([join(directory, "npm.jsonl.gz")]);
  const data = await xrayData(read, run.slice(0, 10), years);
  const bytes = pack(data);
  console.log({
    packages: data.roots.length,
    releases: data.releases.length,
    past: data.past?.map(({ asOf, releases }) => `${asOf}: ${releases.length}`),
    bytes: bytes.length,
  });
  await writeFile(out, bytes);
}

if (isMain(import.meta.url)) {
  const [directory, out, years = "0"] = process.argv.slice(2);
  if (!directory || !out || !/^\d$/u.test(years))
    throw new Error("Usage: build <npm-crawl-directory> <out-file> [years]");
  await main(directory, out, Number(years));
}
