import { readFile } from "node:fs/promises";
import { isoDate } from "./canonical.js";
import { formatPurl } from "../../src/purl.js";
import { PHP_PACKAGE_CANDIDATES } from "./php-candidates.js";
import {
  abandonmentOf,
  type Abandoned,
  abandonedAboveFloor,
  isComposerPackageName,
  PACKAGIST_DOWNLOAD_FLOOR,
  PACKAGIST_LIST_URL,
  readPackagistIndex,
  replacementKind,
} from "./packagist-list.js";
import { PACKAGIST_SELECTION_FILE, parseSelection } from "./selection/packagist-top.js";
import { fetchJson, ImporterError } from "./types.js";
import type { DraftRule, Importer, ImporterContext, ImporterOutput } from "./types.js";

export { isComposerPackageName };

/** Packagist's description of the Composer metadata this importer reads. */
const PACKAGIST_API_URL = "https://packagist.org/apidoc";
/** Composer v2 metadata root. One package is `${PACKAGIST_METADATA_ROOT}/<vendor>/<name>.json`. */
const PACKAGIST_METADATA_ROOT = "https://repo.packagist.org/p2";

const SOURCES = [
  { title: "Packagist API", url: PACKAGIST_API_URL },
  { title: "Packagist package list", url: PACKAGIST_LIST_URL },
  { title: "Packagist Composer metadata", url: `${PACKAGIST_METADATA_ROOT}/` },
];

export const metadataUrl = (name: string) => `${PACKAGIST_METADATA_ROOT}/${name}.json`;
export const packagePageUrl = (name: string) => `https://packagist.org/packages/${name}`;

/** Rule id for an abandoned package, matching the curated `php.package.<vendor>.<name>.abandoned` ids. */
function abandonedRuleId(name: string): string {
  const slug = name
    .toLowerCase()
    .replaceAll("/", ".")
    .replace(/[^a-z0-9.]+/g, "-")
    .replace(/^[.-]+|[.-]+$/g, "");
  return `php.package.${slug}.abandoned`;
}

function versionsOf(body: unknown, name: string): unknown[] | undefined {
  if (typeof body !== "object" || body === null || Array.isArray(body)) return undefined;
  const packages = (body as { packages?: unknown }).packages;
  if (typeof packages !== "object" || packages === null || Array.isArray(packages)) return undefined;
  const versions = (packages as Record<string, unknown>)[name];
  return Array.isArray(versions) ? versions : undefined;
}

function purl(name: string): string {
  const slash = name.indexOf("/");
  return formatPurl({ type: "composer", namespace: name.slice(0, slash), name: name.slice(slash + 1) });
}

function summary(name: string, replacement: string | undefined, namesPackage: boolean): string {
  const marked = `Packagist marks ${name} as abandoned and no longer maintained`;
  if (replacement === undefined) return `${marked}.`;
  if (namesPackage) return `${marked}, and the author suggests using ${replacement} instead.`;
  return `${marked}, and the author points to ${replacement}.`;
}

function draft(name: string, { replacement }: Abandoned, names: ReadonlyMap<string, unknown>): DraftRule {
  const successor =
    replacement !== undefined && replacement !== name && replacementKind(replacement, names) === "package";
  return {
    id: abandonedRuleId(name),
    ecosystem: "php",
    purl: purl(name),
    vers: "vers:composer/*",
    event: "deprecated",
    title: `${name} is abandoned`,
    summary: summary(name, replacement, successor),
    severity: "high",
    confidence: "likely",
    confidenceNote:
      "Packagist directly confirms abandonment. Its metadata gives no abandonment date and the draft awaits review.",
    ...(replacement !== undefined && { replacement }),
    ...(successor && { replacements: [{ name: replacement, purl: purl(replacement), kind: "successor" }] }),
    sources: [
      { title: `${name} on Packagist`, url: packagePageUrl(name) },
      { title: `${name} Composer metadata`, url: metadataUrl(name) },
    ],
  };
}

/** Drafts abandoned-package rules for `names`. Exported so tests can cover names the candidate list does not hold. */
export async function importAbandonedPackages(
  context: ImporterContext,
  names: readonly string[],
  candidateIndex?: Awaited<ReturnType<typeof readPackagistIndex>>,
): Promise<ImporterOutput> {
  const rules: DraftRule[] = [];
  const notes: string[] = [];
  const index = candidateIndex ?? (await readPackagistIndex(context));

  for (const name of [...new Set(names)].sort()) {
    if (!isComposerPackageName(name)) {
      notes.push(`Skipped ${name}: not a valid Composer package name.`);
      continue;
    }
    const indexFlag = index.get(name);
    if (indexFlag === undefined) continue;
    let body: unknown;
    try {
      body = await fetchJson<unknown>(context, metadataUrl(name), { accept: "application/json" });
    } catch (error) {
      // A removed package is worth a note. Any other failure must not look like "nothing is abandoned".
      if (error instanceof ImporterError && /HTTP 404/.test(error.message)) {
        notes.push(`Skipped ${name}: not found on Packagist.`);
        continue;
      }
      throw error;
    }
    const versions = versionsOf(body, name);
    if (versions === undefined) {
      notes.push(`Skipped ${name}: Packagist metadata has no version list.`);
      continue;
    }
    const abandoned = abandonmentOf(versions);
    if (abandoned === "none") {
      notes.push(`Skipped ${name}: Composer metadata does not confirm the index flag.`);
      continue;
    }
    if (abandoned === "conflict") {
      notes.push(`Skipped ${name}: versions disagree about the abandoned flag.`);
      continue;
    }
    if (abandoned === "unusable") {
      notes.push(`Skipped ${name}: the abandoned flag is not true or a replacement string.`);
      continue;
    }
    if ((abandoned.replacement ?? true) !== indexFlag) {
      notes.push(`Skipped ${name}: Composer metadata and the package list disagree about the abandoned flag.`);
      continue;
    }
    const candidate = draft(name, abandoned, index);
    if (candidateIndex) {
      const source = metadataUrl(name);
      candidate.singleSource = {
        reason: "sole-publisher",
        note: "Packagist is the publisher of the flag shown on the package page and in the Composer metadata.",
      };
      candidate.noDeadline = { reason: "vendor-gives-no-date", source, checkedAt: isoDate(context.now) };
      if (!abandoned.replacement) candidate.noSuccessor = { reason: "vendor-names-none", source };
    }
    rules.push(candidate);
  }

  return { rules, notes };
}

const selection = parseSelection(JSON.parse(await readFile(PACKAGIST_SELECTION_FILE, "utf8")) as unknown);

export const phpPackagistAbandonedImporter: Importer = {
  id: "php-2",
  ecosystem: "php",
  description: "Direct Composer packages Packagist marks abandoned, from the Composer metadata abandoned flag",
  sources: SOURCES,

  import(context) {
    return importAbandonedPackages(context, [...selection.names, ...PHP_PACKAGE_CANDIDATES]);
  },
};

const packagistWithCandidatesImporter = {
  ...phpPackagistAbandonedImporter,
  description: "Abandoned Packagist packages above the download floor, confirmed by Composer metadata",
  async import(context, additional: readonly string[] = []) {
    const index = await readPackagistIndex(context);
    const candidates = await abandonedAboveFloor(context, index);
    const output = await importAbandonedPackages(context, [...candidates, ...additional], index);
    return {
      ...output,
      observedPurls: [
        ...output.rules.map(({ purl }) => purl),
        ...additional
          .filter((name) => index.has(name) && index.get(name) === undefined)
          .map((name) => "pkg:composer/" + name),
      ],
      notes: [
        `${candidates.length} abandoned packages have at least ${PACKAGIST_DOWNLOAD_FLOOR} lifetime downloads.`,
        ...output.notes,
      ],
    };
  },
} satisfies Importer;

export const fullPackagistImporter: Importer = packagistWithCandidatesImporter;
export function packagistWithCandidates(additional: string[]): Importer {
  return { ...fullPackagistImporter, import: (context) => packagistWithCandidatesImporter.import(context, additional) };
}
