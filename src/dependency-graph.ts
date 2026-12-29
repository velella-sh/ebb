import { EbbError } from "./errors.js";
import { releaseLineOf } from "./line-states.js";
import { isIsoDate } from "./registry.js";

type Requirements = Record<string, string>;

/** Direct requirements of the registry release chosen for a line. */
export interface LineDependencies {
  /** The registry version whose requirements were collected. */
  version: string;
  /** Registry dependency names and constraints, PyPI requirement strings, or NuGet framework groups. */
  requirements: Record<string, string> | string[] | Record<string, Record<string, string>>;
}

/** Cargo feature data of one release, used to apply the features that a dependency requests. */
export interface CargoFeatureData {
  /** The crate's features and their members, limited to those that can change its dependencies. */
  features: Readonly<Record<string, readonly string[]>>;
  /** Normal dependencies. `alias` is the renamed dependency name, or empty. */
  dependencies: readonly (readonly [
    name: string,
    range: string,
    alias: string,
    optional: boolean,
    target: boolean,
    defaultFeatures: boolean,
    features: readonly string[],
  ])[];
}

/** One release in the graph's historical catalog. */
export interface DependencyRelease {
  /** Registry version string. */
  version: string;
  /** UTC publication day, if known. */
  published: string | null;
  /** Runtime requirements; null means that release metadata was not collected. */
  requirements: Readonly<Record<string, string>> | readonly string[] | null;
  /** Registry declarations outside the supported runtime projection, with their reasons. */
  omissions?: readonly (readonly [requirement: string, reason: string])[];
  /**
   * Set for a Cargo release whose dependencies depend on the requested features. It replaces `requirements` and
   * `omissions`, which hold the default feature projection for readers without feature support.
   */
  cargo?: CargoFeatureData;
}

/** Random-access bytes from a local file, Blob or another caller-provided source. */
export interface DependencyGraphSource {
  /** Total bytes in the file. */
  size: number;
  /** Read exactly `length` bytes at `offset`, from the same immutable snapshot for every call. */
  read(offset: number, length: number): Promise<Uint8Array>;
}

/** A graph opened from its header and directory. */
export interface DependencyGraph {
  /** Direct requirements for a canonical versionless purl and release line, if the crawl collected them. */
  lookup(purl: string, line: string): Promise<LineDependencies | null>;
  /** Recorded releases for a canonical versionless purl, including releases with missing requirements. */
  releases?(purl: string): Promise<DependencyRelease[]>;
}

/** @internal Shared with the release writer. */
export const dependencyGraphLimits = {
  file: 64 * 1024 * 1024,
  historyFile: 256 * 1024 * 1024,
  compressed: 1024 * 1024,
  raw: 4 * 1024 * 1024,
  header: 16,
};

const keyPattern = /^pkg:(npm|pypi|gem|cargo|composer|nuget)\/[\x21-\x7e]+\t(?:[0-9]+|0\.[0-9]+)$/u;

function reject(reason: string): never {
  throw new EbbError("data-unavailable", `Invalid dependency graph: ${reason}.`);
}

function isLength(value: unknown, maximum: number): value is number {
  return typeof value === "number" && Number.isInteger(value) && value > 0 && value <= maximum;
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isRequirements(value: unknown): value is Requirements {
  return isObject(value) && Object.values(value).every((item) => typeof item === "string");
}

/** @internal Shared with the release writer. */
export function isDependencyRecord(
  key: unknown,
  version: unknown,
  requirements: unknown,
): requirements is LineDependencies["requirements"] {
  if (
    typeof key !== "string" ||
    !keyPattern.test(key) ||
    typeof version !== "string" ||
    releaseLineOf(version) !== key.slice(key.indexOf("\t") + 1)
  )
    return false;
  if (key.startsWith("pkg:pypi/"))
    return Array.isArray(requirements) && requirements.every((v) => typeof v === "string");
  if (key.startsWith("pkg:nuget/")) return isObject(requirements) && Object.values(requirements).every(isRequirements);
  return isRequirements(requirements);
}

const isStrings = (value: unknown) => Array.isArray(value) && value.every((item) => typeof item === "string");

function isCargoFeatureData(value: unknown) {
  return (
    isObject(value) &&
    isObject(value.features) &&
    Object.values(value.features).every(isStrings) &&
    Array.isArray(value.dependencies) &&
    value.dependencies.every(
      (item: unknown) =>
        Array.isArray(item) &&
        item.length === 7 &&
        isStrings(item.slice(0, 3)) &&
        item.slice(3, 6).every((flag) => typeof flag === "boolean") &&
        isStrings(item[6]),
    )
  );
}

/** @internal The trailing historical catalog of a line block entry. */
export function isDependencyHistory(value: unknown): value is DependencyRelease[] {
  return (
    Array.isArray(value) &&
    value.every(
      (release: unknown) =>
        isObject(release) &&
        typeof release.version === "string" &&
        (release.cargo === undefined || isCargoFeatureData(release.cargo)) &&
        (release.published === null || (typeof release.published === "string" && isIsoDate(release.published))) &&
        (release.requirements === null ||
          isRequirements(release.requirements) ||
          (Array.isArray(release.requirements) && release.requirements.every((item) => typeof item === "string"))) &&
        (release.omissions === undefined ||
          (Array.isArray(release.omissions) &&
            release.omissions.every(
              (item: unknown) =>
                Array.isArray(item) && item.length === 2 && item.every((part) => typeof part === "string"),
            ))),
    )
  );
}

async function inflate(bytes: Uint8Array, limit: number, exact = false): Promise<unknown> {
  try {
    const reader = new Blob([new Uint8Array(bytes)])
      .stream()
      .pipeThrough(new DecompressionStream("deflate"))
      .getReader();
    const decoder = new TextDecoder("utf-8", { fatal: true });
    let text = "";
    let length = 0;
    for (;;) {
      const chunk = await reader.read();
      if (chunk.done) break;
      length += chunk.value.length;
      if (length > limit) {
        await reader.cancel();
        reject("a part inflates past its size limit");
      }
      text += decoder.decode(chunk.value, { stream: true });
    }
    if (exact && length !== limit) reject("block size mismatch");
    return JSON.parse(text + decoder.decode()) as unknown;
  } catch (error) {
    if (error instanceof EbbError) throw error;
    reject("a part does not inflate to UTF-8 JSON");
  }
}

/** Open the dependency graph by reading its header and compressed directory. */
export async function openDependencyGraph(source: DependencyGraphSource): Promise<DependencyGraph> {
  const limits = dependencyGraphLimits;
  const size = source.size;
  if (!Number.isInteger(size) || size < limits.header || size > limits.historyFile) reject("file size");
  async function read(offset: number, length: number) {
    const bytes = await source.read(offset, length);
    if (bytes.length !== length) reject("short read");
    return bytes;
  }
  const header = await read(0, limits.header);
  const view = new DataView(header.buffer, header.byteOffset, header.byteLength);
  if (view.getUint32(0) !== 0x45424447) reject("file signature");
  if (header[4] !== 1) reject("unsupported major version");
  if (header[5] === 0 && size > limits.file) reject("file size");
  if (view.getUint16(6) !== 0) reject("reserved bytes");
  if (view.getUint32(12) !== size) reject("truncated or extended file");
  const directoryLength = view.getUint32(8);
  if (!isLength(directoryLength, Math.min(limits.compressed, size - limits.header))) reject("directory length");
  const directory = await inflate(await read(limits.header, directoryLength), limits.raw);
  if (!isObject(directory) || !Array.isArray(directory.blocks)) reject("directory");

  let offset = limits.header + directoryLength;
  let previous = "";
  const blocks = directory.blocks.map((entry: unknown) => {
    if (!Array.isArray(entry)) reject("directory entry");
    const [first, compressed, raw] = entry as unknown[];
    if (typeof first !== "string" || !keyPattern.test(first) || first <= previous) reject("directory key order");
    if (!isLength(compressed, Math.min(limits.compressed, size - offset)) || !isLength(raw, limits.raw))
      reject("block length");
    previous = first;
    const start = offset;
    offset += compressed;
    return { first, start, compressed, raw };
  });
  if (offset !== size) reject("block lengths do not fill the file");

  const minor = header[5]!;
  function blockFor(key: string) {
    let low = 0;
    for (let high = blocks.length; low < high; ) {
      const middle = (low + high) >>> 1;
      if (blocks[middle]!.first <= key) low = middle + 1;
      else high = middle;
    }
    return low - 1;
  }
  async function readBlock(index: number) {
    const block = blocks[index]!;
    const end = blocks[index + 1]?.first;
    const entries = await inflate(await read(block.start, block.compressed), block.raw, true);
    if (!Array.isArray(entries) || entries[0]?.[0] !== block.first) reject("block start");
    let previousKey = "";
    return (entries as unknown[]).map((entry) => {
      if (!Array.isArray(entry) || typeof entry[0] !== "string" || typeof entry[1] !== "string") reject("line entry");
      const [key, version] = entry as [string, string, ...unknown[]];
      const requirements: unknown = entry[2];
      if (key <= previousKey || (end !== undefined && key >= end) || !isDependencyRecord(key, version, requirements))
        reject("line entry");
      previousKey = key;
      return { key, version, requirements, history: minor >= 1 ? (entry[3] as unknown) : undefined };
    });
  }

  return {
    async lookup(purl, line) {
      const key = `${purl}	${line}`;
      if (!keyPattern.test(key)) return null;
      const index = blockFor(key);
      if (index < 0) return null;
      const match = (await readBlock(index)).find((entry) => entry.key === key);
      return match ? { version: match.version, requirements: match.requirements } : null;
    },
    ...(minor >= 1 && {
      async releases(purl: string) {
        const prefix = `${purl}\t`;
        if (!keyPattern.test(`${prefix}0`)) return [];
        const releases: DependencyRelease[] = [];
        for (let index = Math.max(0, blockFor(prefix)); index < blocks.length; index++) {
          const { first } = blocks[index]!;
          if (first > prefix && !first.startsWith(prefix)) break;
          for (const { key, history } of await readBlock(index)) {
            if (!key.startsWith(prefix) || history === undefined) continue;
            if (!isDependencyHistory(history)) reject("release history");
            for (const release of history) releases.push(release);
          }
        }
        return releases;
      },
    }),
  };
}
