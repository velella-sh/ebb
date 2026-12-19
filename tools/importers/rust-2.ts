import { isoDate } from "./canonical.js";
import { RUSTSEC_COMMIT, RUST_CRATE_CANDIDATES, type RustSecCandidate } from "./rust-candidates.js";
import { rustSecUnmaintained, rustSecUrl } from "./rustsec.js";
import { fetchJson, ImporterError } from "./types.js";
import type { DraftRule, Importer } from "./types.js";

export const CRATES_INDEX_URL = "https://index.crates.io";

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

const cratesImporter = {
  id: "rust-2",
  ecosystem: "rust",
  description: "Yanked versions of reviewed crates, from the crates.io index that Cargo itself reads",
  sources: [{ title: "crates.io index", url: CRATES_INDEX_URL }],

  async import(context, discovered?: readonly string[]) {
    const rules: DraftRule[] = [];
    const notes: string[] = [];
    const observedPurls: string[] = [];
    for (const name of [...new Set(discovered ?? RUST_CRATE_CANDIDATES)].sort()) {
      let text: string;
      try {
        text = await context.fetchText(`${CRATES_INDEX_URL}/${indexPath(name)}`);
      } catch (error) {
        if (!discovered || !(error instanceof Error) || !/HTTP 404/.test(error.message)) throw error;
        notes.push(`Skipped ${name}: not found on crates.io.`);
        continue;
      }
      const yanked: string[] = [];
      let total = 0;
      for (const line of text.split("\n")) {
        if (line.trim() === "") continue;
        let entry: { name?: unknown; vers?: unknown; yanked?: unknown };
        try {
          entry = JSON.parse(line) as typeof entry;
        } catch {
          continue;
        }
        if (entry.name !== name || typeof entry.vers !== "string") continue;
        total += 1;
        if (entry.yanked === true) yanked.push(entry.vers);
      }
      if (total === 0) {
        notes.push(`Skipped ${name}: the index has no versions for it.`);
        continue;
      }
      observedPurls.push("pkg:cargo/" + name);
      if (yanked.length === 0) {
        notes.push(`${name}: none of its ${total} versions is yanked, so there is nothing to draft.`);
        continue;
      }
      const versions = [...new Set(yanked)].sort(compareVersions);
      rules.push({
        id: `rust.crate.${name.replace(/_/g, "-")}.yanked`,
        ecosystem: "rust",
        purl: `pkg:cargo/${name}`,
        vers: `vers:cargo/${versions.join("|")}`,
        event: "removed",
        title: `${versions.length} version${versions.length === 1 ? "" : "s"} of ${name} ${versions.length === 1 ? "is" : "are"} yanked`,
        summary: `crates.io lists ${versions.length === 1 ? "this version" : "these versions"} of ${name} as yanked: ${versions.join(", ")}. A yanked version has been withdrawn by its maintainers: new projects cannot depend on it, and a lockfile that pins one should move to a version that is not yanked.`,
        severity: "medium",
        replacement: `A version of ${name} that is not yanked`,
        sources: [
          { title: `${name} versions on crates.io`, url: `https://crates.io/crates/${name}/versions` },
          { title: "Cargo: yanking a version", url: "https://doc.rust-lang.org/cargo/commands/cargo-yank.html" },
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
            : { noSuccessor: { reason: "vendor-names-none", source: url } }),
          noDeadline: { reason: "vendor-gives-no-date", source: url, checkedAt: isoDate(context.now) },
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
