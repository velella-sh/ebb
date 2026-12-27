// Readers for the two registry database dumps: crates.io CSV files and the RubyGems PostgreSQL COPY stream.
import { createReadStream, createWriteStream } from "node:fs";
import { rename } from "node:fs/promises";
import { createInterface } from "node:readline";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { createGunzip } from "node:zlib";
import { CRAWL_USER_AGENT, crawlSources } from "./sources.js";

export type Row = Record<string, string>;

/** Stream a large download to disk, so an interrupted run never leaves a partial file under the final name. */
export async function download(url: string, file: string, request: typeof fetch = fetch): Promise<void> {
  const response = await request(url, { headers: { "user-agent": CRAWL_USER_AGENT } });
  if (!response.ok || !response.body) throw new Error(`GET ${url} failed: HTTP ${response.status}`);
  await pipeline(Readable.fromWeb(response.body as never), createWriteStream(`${file}.part`));
  await rename(`${file}.part`, file);
}

/** The newest published dump and when it was written. */
export async function latestDump(registry: "rubygems" | "crates", request: typeof fetch = fetch) {
  const headers = { "user-agent": CRAWL_USER_AGENT };
  let url: string = crawlSources.crates.metadata;
  if (registry === "rubygems") {
    const bucket = "https://rubygems-dumps.s3.us-west-2.amazonaws.com/";
    const listing = await (
      await request(`${bucket}?list-type=2&prefix=production/public_postgresql/`, { headers })
    ).text();
    const keys = [...listing.matchAll(/<Key>([^<]+public_postgresql\.tar)<\/Key>/gu)].map((match) => match[1]!).sort();
    if (!keys.length) throw new Error("The RubyGems bucket lists no dump.");
    url = bucket + keys.at(-1)!;
  }
  const head = await request(url, { method: "HEAD", headers });
  if (!head.ok) throw new Error(`HEAD ${url} failed: HTTP ${head.status}`);
  return { url, modified: head.headers.get("last-modified") };
}

/** RFC 4180 rows keyed by the header line. Quoted fields may span lines and chunks. */
export async function* csvRows(chunks: AsyncIterable<string>): AsyncGenerator<Row> {
  let header: string[] | undefined;
  let fields: string[] = [];
  let field = "";
  let quoted = false;
  let closed = false;
  for await (const chunk of chunks)
    for (const character of chunk) {
      if (quoted) {
        if (character === '"') [quoted, closed] = [false, true];
        else field += character;
        continue;
      }
      if (character === '"') {
        // A quote right after a closing quote is an escaped quote.
        if (closed) field += character;
        [quoted, closed] = [true, false];
        continue;
      }
      closed = false;
      if (character === ",") {
        fields.push(field);
        field = "";
      } else if (character === "\n") {
        fields.push(field);
        if (header) yield Object.fromEntries(header.map((name, index) => [name, fields[index] ?? ""]));
        else header = fields;
        [fields, field] = [[], ""];
      } else if (character !== "\r") field += character;
    }
}

export const csvFile = (path: string) => csvRows(createReadStream(path, "utf8"));

const escapes: Record<string, string> = { "\\": "\\", t: "\t", n: "\n", r: "\r" };

/** Rows of the wanted tables in a plain `pg_dump`. A `\N` value is omitted. */
export async function* copyRows(path: string, tables: readonly string[]): AsyncGenerator<[string, Row]> {
  const input = path.endsWith(".gz") ? createReadStream(path).pipe(createGunzip()) : createReadStream(path);
  let table: string | undefined;
  let columns: string[] = [];
  for await (const line of createInterface({ input, crlfDelay: Infinity })) {
    if (table === undefined) {
      const copy = /^COPY public\.(\w+) \((.*)\) FROM stdin;$/u.exec(line);
      if (!copy || !tables.includes(copy[1]!)) continue;
      table = copy[1]!;
      columns = copy[2]!.split(", ").map((name) => name.replaceAll('"', ""));
    } else if (line === "\\.") table = undefined;
    else {
      const values = line.split("\t");
      const row: Row = {};
      for (const [index, name] of columns.entries()) {
        const value = values[index];
        if (value !== undefined && value !== "\\N")
          row[name] = value.includes("\\") ? value.replace(/\\([\\tnr])/gu, (_, code) => escapes[code]!) : value;
      }
      yield [table, row];
    }
  }
}
