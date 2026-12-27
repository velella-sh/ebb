import { EbbError } from "./errors.js";
import { type LineState, releaseLineOf, type ReleaseLineState } from "./line-states.js";

/** The line states of many packages, read from one file. Format: docs/spec/line-index.md. */
export interface LineIndex {
  /** UTC observation day by package URL type. A type that is absent was not covered.
   * @experimental
   */
  observed: Readonly<Record<string, string>>;
  /** Every line state of a versionless package URL in canonical form; empty when the package is absent.
   * @experimental
   */
  lookup(purl: string): Promise<ReleaseLineState[]>;
}

const MIB = 1024 * 1024;
const STATES: readonly LineState[] = ["active", "quiet", "superseded"];

function reject(reason: string): never {
  throw new EbbError("data-unavailable", `Invalid line index: ${reason}.`);
}

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const isLength = (value: unknown, limit: number): value is number =>
  Number.isInteger(value) && (value as number) > 0 && (value as number) <= limit;

/** Inflate one zlib stream, stopping as soon as it passes `limit` bytes. */
async function inflate(bytes: Uint8Array<ArrayBuffer>, limit: number): Promise<{ value: unknown; length: number }> {
  const reader = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("deflate")).getReader();
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let text = "";
  let length = 0;
  try {
    for (;;) {
      const chunk = await reader.read();
      if (chunk.done) break;
      length += chunk.value.length;
      if (length > limit) {
        await reader.cancel();
        reject("a part inflates past its length");
      }
      text += decoder.decode(chunk.value, { stream: true });
    }
    return { value: JSON.parse(text + decoder.decode()), length };
  } catch (error) {
    if (error instanceof EbbError) throw error;
    reject("a part does not inflate to JSON");
  }
}

/** Open a line index. Every length is checked before anything is inflated. */
export async function openLineIndex(bytes: Uint8Array): Promise<LineIndex> {
  if (bytes.length < 16 || bytes.length > 64 * MIB) reject("wrong size");
  // A private copy: a caller that reuses its buffer must not change what was checked.
  const file = new Uint8Array(bytes);
  const view = new DataView(file.buffer);
  if (view.getUint32(0) !== 0x45424c49) reject("not a line index");
  if (file[4] !== 1) reject("unsupported major version");
  if (view.getUint16(6) !== 0) reject("reserved bytes are set");
  const directoryLength = view.getUint32(8);
  if (view.getUint32(12) !== file.length) reject("truncated or extended");
  if (!isLength(directoryLength, Math.min(MIB, file.length - 16))) reject("directory length");

  const directory = (await inflate(file.subarray(16, 16 + directoryLength), 4 * MIB)).value;
  if (!isObject(directory) || !isObject(directory.sources) || !Array.isArray(directory.blocks)) reject("directory");
  const sources = new Map<string, { url: string; observed: string }>();
  for (const [type, source] of Object.entries(directory.sources)) {
    if (!isObject(source) || typeof source.url !== "string" || typeof source.observed !== "string") reject("source");
    sources.set(type, { url: source.url, observed: source.observed });
  }
  let offset = 16 + directoryLength;
  let previous = "";
  const blocks = directory.blocks.map((block: unknown) => {
    if (!Array.isArray(block)) reject("block entry");
    const [first, compressed, raw] = block as unknown[];
    if (typeof first !== "string" || first <= previous) reject("block order");
    if (!isLength(compressed, Math.min(MIB, file.length - offset)) || !isLength(raw, 4 * MIB)) reject("block length");
    previous = first;
    offset += compressed;
    return { first, start: offset - compressed, end: offset, raw };
  });
  if (offset !== file.length) reject("block lengths do not fill the file");

  return {
    observed: Object.fromEntries([...sources].map(([type, { observed }]) => [type, observed])),
    async lookup(purl) {
      let low = 0;
      for (let high = blocks.length; low < high; ) {
        const middle = (low + high) >> 1;
        if (blocks[middle]!.first <= purl) low = middle + 1;
        else high = middle;
      }
      const block = blocks[low - 1];
      if (!block) return [];
      // shortcut: each lookup inflates its block again; cache blocks if callers look up a whole lockfile.
      const { value, length } = await inflate(file.subarray(block.start, block.end), block.raw);
      if (length !== block.raw || !isObject(value) || !Object.hasOwn(value, block.first)) reject("block content");
      if (!Object.hasOwn(value, purl)) return [];
      const record = value[purl];
      const type = purl.slice(4, purl.indexOf("/"));
      const source = sources.get(type);
      if (!source || !Array.isArray(record) || typeof record[0] !== "string") reject("record");
      const [pageName, ...entries] = record as [string, ...unknown[]];
      let name = pageName;
      try {
        name ||= decodeURIComponent(purl.slice(purl.indexOf("/") + 1));
      } catch {
        reject("key encoding");
      }
      let day = 0;
      return entries.map((entry) => {
        if (!Array.isArray(entry)) reject("line entry");
        const [code, delta, version] = entry as unknown[];
        const state = STATES[code as number];
        if (typeof code !== "number" || !state || !Number.isInteger(delta) || typeof version !== "string")
          reject("line entry");
        const line = releaseLineOf(version);
        if (line === undefined) reject("release version");
        day += delta as number;
        if (day < 0 || day > 2_932_896) reject("line date");
        return {
          purl,
          line,
          state,
          date: new Date(day * 86_400_000).toISOString().slice(0, 10),
          url: source.url.split("{name}").join(name).split("{version}").join(version),
          observed: source.observed,
        };
      });
    },
  };
}
