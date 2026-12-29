// Build the data file of the dependency X-ray page from one npm registry crawl.
// Usage: node --max-old-space-size=12000 dist/tools/site-data/xray/build.js <directory with npm.jsonl.gz> <out file>
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { gzipSync } from "node:zlib";
import { releaseLineOf } from "../../../src/line-states.js";
import { resolveReleases } from "../../chokepoints/rank.js";
import { isMain } from "../../process/exec.js";
import { readCrawlPackages } from "../../release/build-dependency-graph.js";
import { STATES, type XrayData } from "./data.js";

/** The limit Mizzen puts on one page's tool data. */
const MAX_BYTES = 10 * 1024 * 1024;
const PREFIX = "pkg:npm/";

export async function xrayData(read: () => ReturnType<typeof readCrawlPackages>, asOf: string): Promise<XrayData> {
  const { tops, releases, states } = await resolveReleases(read, asOf);
  const ids = [...releases.keys()];
  const index = new Map(ids.map((id, i) => [id, i]));
  const names = new Map<string, number>();
  const rows = ids.map((id): XrayData["releases"][number] => {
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
    schemaVersion: "ebb.xray.v1",
    asOf,
    names: [...names.keys()],
    releases: rows,
    roots: tops.map((id) => index.get(id)!),
  };
}

async function main(directory: string, out: string) {
  const { run } = JSON.parse(await readFile(join(directory, "state.json"), "utf8")) as { run: string };
  const data = await xrayData(() => readCrawlPackages([join(directory, "npm.jsonl.gz")]), run.slice(0, 10));
  const bytes = gzipSync(JSON.stringify(data), { level: 9 });
  console.log({ packages: data.roots.length, releases: data.releases.length, bytes: bytes.length });
  if (bytes.length > MAX_BYTES) throw new Error(`The X-ray data is ${bytes.length} bytes, over ${MAX_BYTES}.`);
  await writeFile(out, bytes);
}

if (isMain(import.meta.url)) {
  const [directory, out] = process.argv.slice(2);
  if (!directory || !out) throw new Error("Usage: build <npm-crawl-directory> <out-file>");
  await main(directory, out);
}
