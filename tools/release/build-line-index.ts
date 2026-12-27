// Pack release line states into the line index. Format: docs/spec/line-index.md.
// Usage: node dist/tools/release/build-line-index.js --out <file> <registry>.lines.jsonl.gz...
import { createReadStream } from "node:fs";
import { writeFile } from "node:fs/promises";
import { createInterface } from "node:readline";
import { createGunzip, deflateSync } from "node:zlib";
import { releaseLineOf, type ReleaseLineState } from "../../src/line-states.js";
import { isMain } from "../process/exec.js";

/** `dependencies` is only used to measure what an index carrying them would weigh. */
export type IndexRow = ReleaseLineState & { dependencies?: unknown };

const templates: Record<string, string> = {
  npm: "https://www.npmjs.com/package/{name}/v/{version}",
  pypi: "https://pypi.org/project/{name}/{version}/",
  gem: "https://rubygems.org/gems/{name}/versions/{version}",
  cargo: "https://crates.io/crates/{name}/{version}",
  composer: "https://packagist.org/packages/{name}#{version}",
  nuget: "https://www.nuget.org/packages/{name}/{version}",
};
const states = ["active", "quiet", "superseded"];
const MIB = 1024 * 1024;
/** Uncompressed bytes a block aims for: larger compresses better, smaller looks up faster. */
export const BLOCK_BYTES = 32 * 1024;

const order = (left: string, right: string) => (left < right ? -1 : left > right ? 1 : 0);

/** The page name and version a page URL was built from. */
function pageParts(url: string, template: string): [name: string, version: string] {
  const [before, middle, after] = template.split(/\{name\}|\{version\}/u) as [string, string, string];
  const body = url.slice(before.length, url.length - after.length);
  // A version never holds the separator, while an npm name holds `/`.
  const cut = body.lastIndexOf(middle);
  if (!url.startsWith(before) || !url.endsWith(after) || cut < 1) throw new Error(`Unexpected page URL ${url}`);
  return [body.slice(0, cut), body.slice(cut + middle.length)];
}

/** The same input, in any order, gives the same bytes. */
export function buildLineIndex(rows: Iterable<IndexRow>, blockBytes = BLOCK_BYTES): Buffer {
  const packages = new Map<string, Map<string, IndexRow>>();
  const observed = new Map<string, string>();
  const rank = (row: IndexRow) => `${row.date} ${row.url}`;
  for (const row of rows) {
    const type = row.purl.slice(4, row.purl.indexOf("/"));
    if (!templates[type]) throw new Error(`No registry page template for ${row.purl}`);
    if (!/^pkg:[\x21-\x7e]+$/u.test(row.purl)) throw new Error(`Package URL is not ASCII: ${row.purl}`);
    if ((observed.get(type) ?? row.observed) !== row.observed)
      throw new Error(`Two observation days for ${type}: ${observed.get(type)} and ${row.observed}`);
    observed.set(type, row.observed);
    const lines = packages.get(row.purl) ?? new Map<string, IndexRow>();
    packages.set(row.purl, lines);
    const prior = lines.get(row.line);
    // Two names a registry treats as one package: keep the newer release.
    if (!prior || rank(row) > rank(prior)) lines.set(row.line, row);
  }

  const blocks: Buffer[] = [];
  const directory: [string, number, number][] = [];
  let records: string[] = [];
  let size = 0;
  let first = "";
  const flush = () => {
    if (!records.length) return;
    const raw = Buffer.from(`{${records.join(",")}}`);
    const compressed = deflateSync(raw, { level: 9 });
    if (raw.length > 4 * MIB || compressed.length > MIB) throw new Error(`Block at ${first} is too large`);
    blocks.push(compressed);
    directory.push([first, compressed.length, raw.length]);
    records = [];
    size = 0;
  };
  for (const purl of [...packages.keys()].sort(order)) {
    const lines = [...packages.get(purl)!.values()].sort((a, b) =>
      a.line.localeCompare(b.line, "en", { numeric: true }),
    );
    const template = templates[purl.slice(4, purl.indexOf("/"))]!;
    const derived = decodeURIComponent(purl.slice(purl.indexOf("/") + 1));
    let name = "";
    let previous = 0;
    const entries = lines.map((row) => {
      const [page, version] = pageParts(row.url, template);
      // One page name per package: the highest line decides.
      name = page === derived ? "" : page;
      const state = states.indexOf(row.state);
      if (state < 0) throw new Error(`Unknown state ${row.state}`);
      if (releaseLineOf(version) !== row.line) throw new Error(`${row.purl} ${version} is not in line ${row.line}`);
      const day = Date.parse(`${row.date}T00:00:00Z`) / 86_400_000;
      const delta = day - previous;
      previous = day;
      return [state, delta, version, ...(row.dependencies === undefined ? [] : [row.dependencies])];
    });
    const record = `${JSON.stringify(purl)}:${JSON.stringify([name, ...entries])}`;
    if (size + record.length > blockBytes) flush();
    if (!records.length) first = purl;
    records.push(record);
    size += record.length;
  }
  flush();

  const sources = Object.fromEntries(
    [...observed.keys()].sort(order).map((type) => [type, { url: templates[type], observed: observed.get(type) }]),
  );
  const head = deflateSync(Buffer.from(JSON.stringify({ sources, blocks: directory })), { level: 9 });
  if (head.length > MIB) throw new Error("The directory is too large");
  const header = Buffer.alloc(16);
  header.write("EBLI");
  header.writeUInt8(1, 4);
  header.writeUInt32BE(head.length, 8);
  const file = Buffer.concat([header, head, ...blocks]);
  if (file.length > 64 * MIB) throw new Error("The index is too large");
  file.writeUInt32BE(file.length, 12);
  return file;
}

export async function readRows(files: readonly string[]): Promise<IndexRow[]> {
  const rows: IndexRow[] = [];
  for (const file of files) {
    const input = createInterface({ input: createReadStream(file).pipe(createGunzip()), crlfDelay: Infinity });
    for await (const line of input) rows.push(JSON.parse(line) as IndexRow);
  }
  return rows;
}

if (isMain(import.meta.url)) {
  const [flag, out, ...files] = process.argv.slice(2);
  if (flag !== "--out" || !out || !files.length) throw new Error("Usage: build-line-index --out <file> <lines>...");
  const file = buildLineIndex(await readRows(files));
  await writeFile(out, file);
  console.log(`${out}: ${file.length} bytes`);
}
