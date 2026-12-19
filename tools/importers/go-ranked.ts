import { setTimeout as delay } from "node:timers/promises";
import { isoDate } from "./canonical.js";
import { GO_MODULE_CANDIDATES, GO_MODULE_DEPRECATION_URL } from "./go-2.js";
import {
  GO_PROXY,
  GO_VERSION,
  goModUrl,
  goModulePurl,
  isGoModule,
  latestUrl,
  moduleInfo,
  requiredGoModules,
} from "./go-mod.js";
import { goReplacement } from "./go-replacement.js";
import { goRetractionsVers, parseGoRetractions } from "./go-retract.js";
import { GO_RANK_LIMIT, readGoSelection } from "./selection/go-top.js";
import { fetchJson, ImporterError } from "./types.js";
import type { DraftRule, Importer, ImporterContext, ImporterOutput } from "./types.js";

function shortMessage(message: string): string {
  return message.length > 280 ? `${message.slice(0, 279).trimEnd()}…` : message;
}

type ModuleDraft = ImporterOutput & { requirements?: string[] };

async function draftModule(context: ImporterContext, module: string): Promise<ModuleDraft> {
  if (!isGoModule(module) || !module.includes("/"))
    return { rules: [], notes: [`Skipped ${module}: no representable public Go module PURL.`] };

  let sourceUrl: string;
  let latestMod: string;
  let latestVersion: string;
  try {
    const { Version: version } = await fetchJson<{ Version?: unknown }>(context, latestUrl(module));
    if (typeof version !== "string" || !GO_VERSION.test(version))
      return { rules: [], notes: [`Skipped ${module}: @latest did not return a canonical version.`] };
    latestVersion = version;
    sourceUrl = goModUrl(module, version);
    latestMod = await context.fetchText(sourceUrl, { accept: "text/plain" });
  } catch (error) {
    if (error instanceof ImporterError && /HTTP (?:404|410)$/.test(error.message))
      return { rules: [], notes: [`Skipped ${module}: no public latest module metadata.`] };
    throw error;
  }

  const info = moduleInfo(latestMod);
  if (info?.module !== module) {
    return { rules: [], notes: [`Skipped ${module}: the latest go.mod declares ${info?.module ?? "no module"}.`] };
  }

  const slug = module
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ".")
    .replace(/\.+$/, "");
  const base = {
    ecosystem: "go",
    purl: goModulePurl(module),
    event: "deprecated",
    severity: "medium",
    confidence: "likely",
    confidenceNote: "The author's go.mod supplies the lifecycle notice.",
    singleSource: {
      reason: "sole-publisher",
      note: "The module author publishes the applicable directive in go.mod. Go Packages displays upstream module metadata.",
    },
    noDeadline: {
      reason: "vendor-gives-no-date",
      source: sourceUrl,
      checkedAt: isoDate(context.now),
    },
    sources: [{ title: `${module} ${latestVersion} go.mod`, url: sourceUrl }],
  } as const;
  const rules: DraftRule[] = [];
  const { deprecated } = info;
  if (deprecated !== undefined) {
    const target = await goReplacement(module, deprecated, context);
    rules.push({
      ...base,
      sources: [...base.sources],
      id: `go.module.${slug}.deprecated`,
      vers: "vers:golang/*",
      title: `${module} is deprecated`,
      summary: deprecated
        ? `The latest ${module} module declares: "${shortMessage(deprecated)}"`
        : `The latest ${module} module includes a Deprecated directive.`,
      ...(target
        ? { replacement: target.name, replacements: [target] }
        : !/\b(?:use|using|moved to|migrate to|switch to)\b/iu.test(deprecated) && {
            noSuccessor: { reason: "vendor-names-none", source: sourceUrl },
          }),
    });
  }

  const retractions = parseGoRetractions(latestMod);
  const vers = goRetractionsVers(retractions);
  if (vers)
    rules.push({
      ...base,
      sources: [...base.sources],
      id: `go.module.${slug}.retracted`,
      vers,
      title: `${module} versions retracted by its author`,
      noSuccessor: { reason: "vendor-names-none", source: sourceUrl },
      summary: retractions
        .map(
          ({ low, high, rationale }) =>
            `${low === high ? low : `${low} through ${high}`}: ${rationale.replace(/\s+/g, " ").trim() || "no rationale in go.mod"}.`,
        )
        .join(" "),
    });
  return { rules, notes: [], requirements: requiredGoModules(latestMod, false) };
}

export const GO_CLOSURE_DEPTH = 2;

export function goImporterFor(modules: readonly string[], concurrency = 1, depth = 0): Importer {
  return {
    id: "go-2",
    ecosystem: "go",
    description: "Go modules whose latest go.mod declares deprecation or version retractions",
    sources: [
      { title: "Go module deprecation reference", url: GO_MODULE_DEPRECATION_URL },
      { title: "Go module proxy", url: `${GO_PROXY}/` },
    ],

    async import(context) {
      const reference = await context.fetchText("https://go.dev/ref/mod", { accept: "text/html" });
      if (!reference.includes("Deprecated:") || !reference.includes("module-deprecation"))
        return {
          rules: [],
          observedPurls: [],
          notes: ["The Go module reference no longer describes module deprecation comments; no drafts were produced."],
        };

      const rules: DraftRule[] = [];
      const notes: string[] = [];
      const observedPurls: string[] = [];
      const dependencyParents: Record<string, string> = {};
      const seen = new Set<string>();
      let frontier = [...modules];
      for (let level = 0; level <= depth && frontier.length; level++) {
        const identities = new Map<string, string | undefined>();
        for (const module of frontier) {
          const key = module.toLowerCase();
          if (seen.has(key)) continue;
          if (!identities.has(key)) identities.set(key, module);
          else if (identities.get(key) !== module) identities.set(key, undefined);
        }
        const ordered = [...identities].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
        frontier = [];
        for (let index = 0; index < ordered.length; index += concurrency) {
          const batch = ordered.slice(index, index + concurrency);
          const drafts = await Promise.all(
            batch.map(
              ([identity, module]): Promise<ModuleDraft> =>
                module
                  ? draftModule(context, module)
                  : Promise.resolve({
                      rules: [],
                      notes: [`Skipped ${identity}: case-distinct Go modules share the same canonical PURL.`],
                    }),
            ),
          );
          for (const [position, draft] of drafts.entries()) {
            const [identity, module] = batch[position]!;
            seen.add(identity);
            if (module && draft.notes.length === 0) observedPurls.push(goModulePurl(module));
            rules.push(...draft.rules);
            notes.push(...draft.notes);
            if (!module || level === depth) continue;
            for (const requirement of draft.requirements ?? []) {
              frontier.push(requirement);
              if (!seen.has(requirement.toLowerCase()) && !identities.has(requirement.toLowerCase()))
                dependencyParents[requirement] ??= module;
            }
          }
        }
      }
      if (rules.length)
        notes.push(
          "Rules are drafts. Request source captures with archive-sources --backfill --submit --draft, then verify the evidence and complete the review trail before applying.",
        );
      return { rules, notes, observedPurls, ...(depth > 0 && { dependencyParents }) };
    },
  };
}

export async function rankedGoImporter(path: string, depth = 0, additional: string[] = []): Promise<Importer> {
  const selection = await readGoSelection(path);
  if (!selection.search.complete || selection.modules.length !== GO_RANK_LIMIT) {
    throw new ImporterError(
      `The ranked Go selection must contain all ${GO_RANK_LIMIT} modules; refresh it before importing.`,
    );
  }
  const importer = goImporterFor(
    [...GO_MODULE_CANDIDATES, ...additional, ...selection.modules.map(({ module }) => module)],
    4,
    depth,
  );
  if (depth > 0) return importer;
  return {
    ...importer,
    import(context) {
      // Limit requests for the ranked import and leave the context's failure handling in place.
      let nextRequest = 0;
      const paced: ImporterContext = {
        now: context.now,
        async fetchText(url, options) {
          const requestTime = Math.max(Date.now(), nextRequest);
          nextRequest = requestTime + 120;
          await delay(requestTime - Date.now());
          return context.fetchText(url, options);
        },
      };
      return importer.import(paced);
    },
  };
}
