import { createHash } from "node:crypto";
import { isValidStrictSemver } from "../../src/vers/semver.js";
import { versionScheme } from "../../src/vers/index.js";
import { noDeadline, noSuccessor } from "./registry-text.js";
import { RUSTSEC_COMMIT, RUST_CRATE_CANDIDATES, type RustSecCandidate } from "./rust-candidates.js";
import { rustSecUnmaintained, rustSecUrl } from "./rustsec.js";
import { fetchJson, ImporterError } from "./types.js";
import type { DraftRule, Importer } from "./types.js";

export const CRATES_INDEX_URL = "https://index.crates.io";
export const CARGO_YANKING_URL = "https://doc.rust-lang.org/cargo/commands/cargo-yank.html";

/** The sparse-index path of a crate: `1/a`, `2/ab`, `3/a/abc`, or `ab/cd/abcd…`. */
export function indexPath(name: string): string {
  const lower = name.toLowerCase();
  if (lower.length === 1) return `1/${lower}`;
  if (lower.length === 2) return `2/${lower}`;
  if (lower.length === 3) return `3/${lower[0]}/${lower}`;
  return `${lower.slice(0, 2)}/${lower.slice(2, 4)}/${lower}`;
}

/** Orders versions the way Cargo does for plain releases and pre-releases; exact ties keep their order. */
function compareVersions(left: string, right: string): number {
  const split = (version: string) => {
    const [core = "", pre] = version.split("-", 2);
    return { numbers: core.split(".").map((part) => Number.parseInt(part, 10) || 0), pre };
  };
  const a = split(left);
  const b = split(right);
  for (let index = 0; index < 3; index += 1) {
    const difference = (a.numbers[index] ?? 0) - (b.numbers[index] ?? 0);
    if (difference !== 0) return difference;
  }
  if (a.pre === b.pre) return 0;
  if (a.pre === undefined) return 1;
  if (b.pre === undefined) return -1;
  return a.pre < b.pre ? -1 : 1;
}

/** The sparse index body as a line document, so JSON pointers can address one version's flag. */
export function cargoIndexDocument(body: string): { lines: unknown[] } {
  return {
    lines: body
      .split("\n")
      .filter((line) => line.trim() !== "")
      .map((line) => {
        try {
          return JSON.parse(line) as unknown;
        } catch {
          return { raw: line };
        }
      }),
  };
}

export interface CargoIndexRecord {
  /** The crate name as the index publishes it. */
  readonly name: string;
  readonly version: string;
  /** SHA-256 of the crate archive, the immutable content reference of this version. */
  readonly cksum: string;
  readonly yanked: boolean;
  /** JSON pointer to the yank flag in the projected index document. */
  readonly pointer: string;
}

export interface CargoIndexSnapshot {
  readonly name: string;
  readonly purl: string;
  readonly url: string;
  readonly capturedAt: string;
  /** SHA-256 of the response body: the immutable index revision this observation pins. */
  readonly digest: string;
  readonly inventoryComplete: boolean;
  readonly incomplete: readonly string[];
  readonly records: readonly CargoIndexRecord[];
}

export function cargoIndexKey(purl: string, version: string): string {
  return `${purl}@${version}`;
}

const CARGO_CKSUM = /^[a-f0-9]{64}$/u;

/** The index publishes canonical SemVer; the parser tolerates a `v` prefix and padding, the index must not. */
export function isCanonicalCargoVersion(value: string): boolean {
  return value === value.trim() && !/^[vV]/u.test(value) && isValidStrictSemver(value);
}

/**
 * Read one crate's sparse index response. The index is append-only: one JSON line per published
 * version, with the yank flag Cargo itself reads. A line that cannot be read makes the response
 * incomplete, and incomplete responses never establish a reversal.
 */
export function snapshotCargoIndex(name: string, body: string, capturedAt: string): CargoIndexSnapshot {
  const normalized = name.toLowerCase();
  const incomplete: string[] = [];
  const records: CargoIndexRecord[] = [];
  const seen = new Set<string>();
  let canonical = name;
  let lineNumber = 0;
  for (const line of body.split("\n")) {
    if (line.trim() === "") continue;
    const at = lineNumber++;
    const pointer = `/lines/${at}/yanked`;
    let parsed: unknown;
    try {
      parsed = JSON.parse(line);
    } catch {
      incomplete.push(`line ${at + 1} is not JSON`);
      continue;
    }
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      incomplete.push(`line ${at + 1} is not an object`);
      continue;
    }
    const entry = parsed as { name?: unknown; vers?: unknown; cksum?: unknown; yanked?: unknown };
    if (typeof entry.name !== "string" || entry.name.toLowerCase() !== normalized) {
      incomplete.push(`line ${at + 1} does not name ${name}`);
      continue;
    }
    if (typeof entry.vers !== "string" || !entry.vers.trim()) {
      incomplete.push(`line ${at + 1} has no version`);
      continue;
    }
    if (!isCanonicalCargoVersion(entry.vers)) {
      incomplete.push(`line ${at + 1} has an invalid SemVer version ${entry.vers}`);
      continue;
    }
    if (typeof entry.cksum !== "string" || !CARGO_CKSUM.test(entry.cksum)) {
      incomplete.push(`line ${at + 1} has no SHA-256 checksum`);
      continue;
    }
    if (typeof entry.yanked !== "boolean") {
      incomplete.push(`line ${at + 1} has no boolean yank flag`);
      continue;
    }
    if (seen.has(entry.vers)) {
      incomplete.push(`line ${at + 1} repeats ${entry.vers}`);
      continue;
    }
    seen.add(entry.vers);
    canonical = entry.name;
    records.push({
      name: entry.name,
      version: entry.vers,
      cksum: entry.cksum,
      yanked: entry.yanked,
      pointer,
    });
  }
  if (records.length === 0 && body.trim() === "") incomplete.push("no versions");
  return {
    name: canonical,
    purl: `pkg:cargo/${name}`,
    url: `${CRATES_INDEX_URL}/${indexPath(name)}`,
    capturedAt,
    digest: createHash("sha256").update(body).digest("hex"),
    inventoryComplete: incomplete.length === 0,
    incomplete,
    records: records.sort((left, right) => compareVersions(left.version, right.version)),
  };
}

/** Versions the index currently marks as yanked in one complete observation. */
export function cargoYankedVersions(snapshot: CargoIndexSnapshot): string[] {
  return snapshot.records.filter(({ yanked }) => yanked).map(({ version }) => version);
}

export function cargoIndexEligibleKeys(snapshots: readonly CargoIndexSnapshot[]): string[] {
  return [
    ...new Set(
      snapshots.flatMap((snapshot) =>
        cargoYankedVersions(snapshot).map((version) => cargoIndexKey(snapshot.purl, version)),
      ),
    ),
  ].sort();
}

export interface CargoYankCorrections {
  /** A version that was live and is now yanked. */
  readonly withdrawn: readonly { version: string; cksum: string }[];
  /** A version that was yanked and is live again. */
  readonly reinstated: readonly { version: string; cksum: string }[];
  /** A version whose yank flag did not change but whose index record did. */
  readonly changed: readonly { version: string; previous: string; current: string }[];
  /** Versions seen for the first time; the first observation is not the publisher's action date. */
  readonly added: readonly string[];
  /** Versions missing from a complete response; their earlier state is kept, not reversed. */
  readonly missing: readonly string[];
  /** Versions missing from an incomplete response; their earlier state is kept. */
  readonly carried: readonly string[];
  readonly unchanged: readonly string[];
}

const emptyCorrections = (): CargoYankCorrections => ({
  withdrawn: [],
  reinstated: [],
  changed: [],
  added: [],
  missing: [],
  carried: [],
  unchanged: [],
});

/**
 * Compare two observations without rewriting either. Only versions present in both responses can
 * change state: a missing line or a truncated response keeps the earlier answer.
 */
export function compareCargoIndexSnapshots(
  previous: CargoIndexSnapshot,
  current: CargoIndexSnapshot,
): CargoYankCorrections {
  const before = new Map(previous.records.map((record) => [record.version, record]));
  const after = new Map(current.records.map((record) => [record.version, record]));
  const corrections = { ...emptyCorrections() } as {
    withdrawn: { version: string; cksum: string }[];
    reinstated: { version: string; cksum: string }[];
    changed: { version: string; previous: string; current: string }[];
    added: string[];
    missing: string[];
    carried: string[];
    unchanged: string[];
  };
  for (const version of [...new Set([...before.keys(), ...after.keys()])].sort(compareVersions)) {
    const old = before.get(version);
    const now = after.get(version);
    if (old === undefined) {
      corrections.added.push(version);
      continue;
    }
    if (now === undefined) {
      (current.inventoryComplete ? corrections.missing : corrections.carried).push(version);
      continue;
    }
    if (old.yanked === now.yanked && old.cksum === now.cksum) {
      corrections.unchanged.push(version);
    } else if (old.yanked === now.yanked) {
      corrections.changed.push({ version, previous: old.cksum, current: now.cksum });
    } else if (now.yanked && !current.inventoryComplete) {
      // A complete line still proves a withdrawal in a truncated response.
      corrections.withdrawn.push({ version, cksum: now.cksum });
    } else if (!now.yanked && !current.inventoryComplete) {
      // A truncated response must not reverse a prior yank.
      corrections.carried.push(version);
    } else if (now.yanked) {
      corrections.withdrawn.push({ version, cksum: now.cksum });
    } else {
      corrections.reinstated.push({ version, cksum: now.cksum });
    }
  }
  return corrections;
}

export interface CargoVersionHistory {
  readonly version: string;
  /** Consecutive identical observations are collapsed; each entry keeps its revision. */
  readonly observations: readonly { capturedAt: string; digest: string; yanked: boolean; cksum: string }[];
  /** The latest answer. Missing or truncated responses never reverse it. */
  readonly yanked: boolean;
  readonly lastChangedAt?: string;
}

export interface ReplayedCargoIndexSnapshot {
  readonly snapshot: CargoIndexSnapshot;
  readonly corrections: CargoYankCorrections;
}

/** Replay a fixed snapshot sequence, preserving each earlier answer and recording later corrections. */
export function replayCargoIndexSnapshots(snapshots: readonly CargoIndexSnapshot[]): {
  snapshots: ReplayedCargoIndexSnapshot[];
  history: CargoVersionHistory[];
} {
  // Compare against the last known answer, not the raw neighbor: a line that vanished
  // from an earlier response must not come back as a first observation.
  const effective = new Map<string, CargoIndexRecord>();
  const state = new Map<string, { yanked: boolean; lastChangedAt?: string }>();
  const observations = new Map<string, { capturedAt: string; digest: string; yanked: boolean; cksum: string }[]>();
  const replayed: ReplayedCargoIndexSnapshot[] = [];
  for (const [index, snapshot] of snapshots.entries()) {
    const previous = index === 0 ? undefined : { ...snapshots[index - 1]!, records: [...effective.values()] };
    const corrections = previous ? compareCargoIndexSnapshots(previous, snapshot) : emptyCorrections();
    replayed.push({ snapshot: structuredClone(snapshot), corrections });
    const carried = new Set([...corrections.missing, ...corrections.carried]);
    for (const record of snapshot.records) {
      if (carried.has(record.version) && effective.has(record.version)) continue;
      effective.set(record.version, record);
      const prior = state.get(record.version);
      if (!prior) state.set(record.version, { yanked: record.yanked });
      else if (prior.yanked !== record.yanked)
        state.set(record.version, { yanked: record.yanked, lastChangedAt: snapshot.capturedAt });
      const observationsForVersion = observations.get(record.version) ?? [];
      const last = observationsForVersion.at(-1);
      if (!last || last.yanked !== record.yanked || last.cksum !== record.cksum) {
        observationsForVersion.push({
          capturedAt: snapshot.capturedAt,
          digest: snapshot.digest,
          yanked: record.yanked,
          cksum: record.cksum,
        });
        observations.set(record.version, observationsForVersion);
      }
    }
  }
  return {
    snapshots: replayed,
    history: [...state.entries()]
      .map(([version, { yanked, lastChangedAt }]) => ({
        version,
        observations: observations.get(version) ?? [],
        yanked,
        ...(lastChangedAt ? { lastChangedAt } : {}),
      }))
      .sort((left, right) => compareVersions(left.version, right.version)),
  };
}

export function cargoYankCorrectionsSummary(snapshots: readonly CargoIndexSnapshot[]) {
  const replayed = replayCargoIndexSnapshots(snapshots);
  const total = (pick: (corrections: CargoYankCorrections) => readonly unknown[]) =>
    replayed.snapshots.reduce((count, entry) => count + pick(entry.corrections).length, 0);
  return {
    snapshots: snapshots.length,
    withdrawn: total((corrections) => corrections.withdrawn),
    reinstated: total((corrections) => corrections.reinstated),
    changed: total((corrections) => corrections.changed),
    added: total((corrections) => corrections.added),
    missing: total((corrections) => corrections.missing),
    carried: total((corrections) => corrections.carried),
    unchanged: total((corrections) => corrections.unchanged),
  };
}

/** The sparse index URL of a crate, for a source citation or the selection inputs. */
export function cargoIndexUrl(name: string): string {
  return `${CRATES_INDEX_URL}/${indexPath(name)}`;
}

const cratesImporter = {
  id: "rust-2",
  ecosystem: "rust",
  description: "Yanked versions of reviewed crates, from the crates.io index that Cargo itself reads",
  sources: [{ title: "crates.io index", url: CRATES_INDEX_URL }],

  async import(context, discovered?: readonly string[]) {
    const rules: DraftRule[] = [];
    const notes: string[] = [];
    const observedPurls: string[] = [];
    const capturedAt = context.now.toISOString().slice(0, 10);
    for (const name of [...new Set(discovered ?? RUST_CRATE_CANDIDATES)].sort()) {
      let text: string;
      try {
        text = await context.fetchText(cargoIndexUrl(name));
      } catch (error) {
        if (!discovered || !(error instanceof Error) || !/HTTP 404/.test(error.message)) throw error;
        notes.push(`Skipped ${name}: not found on crates.io.`);
        continue;
      }
      const snapshot = snapshotCargoIndex(name, text, capturedAt);
      if (text.trim() === "") {
        notes.push(`Skipped ${name}: the index has no versions for it.`);
        continue;
      }
      observedPurls.push("pkg:cargo/" + name);
      if (!snapshot.inventoryComplete) {
        notes.push(
          `${name}: incomplete index response (${snapshot.incomplete.join("; ")}); the prior answer is preserved and no rule is drafted.`,
        );
        continue;
      }
      // VERS needs full SemVer precedence, so that alpha.2 sorts before alpha.10.
      const versions = cargoYankedVersions(snapshot).sort(versionScheme("cargo").compare);
      if (versions.length === 0) {
        notes.push(`${name}: none of its ${snapshot.records.length} versions is yanked, so there is nothing to draft.`);
        continue;
      }
      rules.push({
        id: `rust.crate.${name.replace(/_/g, "-")}.yanked`,
        ecosystem: "rust",
        purl: `pkg:cargo/${name}`,
        vers: `vers:cargo/${versions.join("|")}`,
        event: "removed",
        title: `${versions.length} version${versions.length === 1 ? "" : "s"} of ${name} ${versions.length === 1 ? "is" : "are"} yanked`,
        summary: `crates.io lists ${versions.length === 1 ? "this version" : "these versions"} of ${name} as yanked: ${versions.join(", ")}. A yanked version has been withdrawn by its maintainers: new projects cannot depend on it, and a lockfile that pins one should move to a version that is not yanked.`,
        severity: "medium",
        noDeadline: noDeadline(cargoIndexUrl(name), context.now),
        noSuccessor: noSuccessor(cargoIndexUrl(name)),
        singleSource: {
          reason: "sole-publisher",
          note: "crates.io publishes the yank flag for these versions.",
        },
        sources: [
          { title: `${name} versions in the crates.io sparse index`, url: cargoIndexUrl(name) },
          { title: "Cargo: yanking a version", url: CARGO_YANKING_URL },
        ],
      });
    }
    return { rules, notes, ...(discovered && { observedPurls }) };
  },
} satisfies Importer;
export const rustYankedImporter: Importer = cratesImporter;

export function rustUnmaintainedImporter(candidates: readonly RustSecCandidate[], additional: string[] = []): Importer {
  return {
    id: "rust-2",
    ecosystem: "rust",
    description: "Unmaintained crates in the pinned RustSec advisory database",
    sources: [
      { title: "RustSec Advisory Database", url: `https://github.com/RustSec/advisory-db/tree/${RUSTSEC_COMMIT}` },
    ],
    async import(context) {
      const rules: DraftRule[] = [];
      const notes: string[] = [];
      const drafted = new Set<string>();
      for (const { id, name, replacement } of [...candidates].sort((a, b) => b.id.localeCompare(a.id))) {
        if (drafted.has(name)) continue;
        const url = rustSecUrl(id);
        const advisory = await fetchJson<Parameters<typeof rustSecUnmaintained>[0]>(context, url, {
          redirect: "error",
        });
        if (!rustSecUnmaintained(advisory, id, name)) {
          notes.push(`${id}: RustSec's OSV record does not confirm a crate-wide status for ${name}.`);
          continue;
        }
        const crateUrl = `https://crates.io/api/v1/crates/${name}`;
        const details = await fetchJson<{ crate?: { id?: string } }>(context, crateUrl, { redirect: "error" }).catch(
          (error: unknown) => {
            if (error instanceof ImporterError && /HTTP 404$/.test(error.message)) return undefined;
            throw error;
          },
        );
        if (details?.crate?.id !== name) {
          notes.push(`${id}: crates.io did not confirm ${name}.`);
          continue;
        }
        drafted.add(name);
        rules.push({
          id: `rust.crate.${name.toLowerCase().replaceAll("_", "-")}.unmaintained`,
          ecosystem: "rust",
          purl: `pkg:cargo/${name}`,
          vers: "vers:cargo/*",
          event: "deprecated",
          title: `${name} is unmaintained`,
          summary: `RustSec advisory ${id} marks the ${name} crate as unmaintained.`,
          severity: "medium",
          ...(replacement
            ? {
                replacement,
                replacements: [{ purl: `pkg:cargo/${replacement}`, name: replacement, kind: "alternative" }],
              }
            : { noSuccessor: noSuccessor(url) }),
          noDeadline: noDeadline(url, context.now),
          sources: [
            { title: `RustSec advisory ${id} (OSV response)`, url },
            { title: `${name} on crates.io`, url: crateUrl },
          ],
        });
      }
      if (!additional.length) return { rules, notes, observedPurls: [] };
      const yanked = await cratesImporter.import(context, additional);
      return {
        rules: [...rules, ...yanked.rules],
        notes: [...notes, ...yanked.notes],
        observedPurls: yanked.observedPurls ?? [],
      };
    },
  };
}
