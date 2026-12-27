import { purlIdentity, normalizePurl, parsePurl } from "../../../src/purl.js";
import { readSbom } from "../../../src/sbom/read.js";

export const MAX_INPUT_BYTES = 5 * 1024 * 1024;
export const MAX_PACKAGES = 2000;

export interface Package {
  /** Versionless package URL. */
  purl: string;
  version?: string;
}

export interface PackageInput {
  packages: Package[];
  /** Entries that carry no usable package URL. */
  skipped: number;
}

/** Read a JSON SBOM, or one package URL per line with an optional version after it. */
export function parseInput(text: string): PackageInput {
  if (new TextEncoder().encode(text).length > MAX_INPUT_BYTES) throw new Error("The input is larger than 5 MiB.");
  const trimmed = text.replace(/^\uFEFF/u, "").trim();
  if (!trimmed) throw new Error("Enter a package list or choose an SBOM file.");
  let entries: { purl?: string | undefined; version?: string | undefined }[];
  if (trimmed.startsWith("{")) {
    entries = readSbom(trimmed).components.map(({ purl, version }) => ({ purl, version }));
  } else {
    entries = trimmed
      .split(/\r?\n/u)
      .map((line) => line.trim())
      .filter((line) => line && !line.startsWith("#"))
      .map((line) => {
        const [purl, version, extra] = line.split(/\s+/u);
        return extra ? {} : { purl, version };
      });
  }
  const found = new Map<string, Package>();
  let skipped = 0;
  for (const entry of entries) {
    try {
      const normal = normalizePurl(entry.purl ?? "");
      const inside = parsePurl(normal).version;
      if (inside && entry.version && inside !== entry.version) throw new Error("Two versions");
      const version = entry.version ?? inside;
      const purl = purlIdentity(normal);
      found.set(`${purl} ${version ?? ""}`, version === undefined ? { purl } : { purl, version });
    } catch {
      skipped++;
    }
  }
  if (!found.size) throw new Error("No package URL found. Use one per line, such as pkg:npm/request@2.88.2.");
  if (found.size > MAX_PACKAGES) throw new Error(`The input has more than ${MAX_PACKAGES} packages.`);
  return { packages: [...found.values()], skipped };
}
