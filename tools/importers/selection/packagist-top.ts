import { writeFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import { isIsoDate } from "../../../src/registry.js";
import { isoDate } from "../canonical.js";
import { isComposerPackageName, readPackagistIndex, replacementKind } from "../packagist-list.js";
import { liveContext } from "../run.js";
import { fetchJson, ImporterError, type ImporterContext } from "../types.js";

export const PACKAGIST_SELECTION_FILE = "tools/importers/selection/packagist-top.json";
export const PACKAGIST_TOP_URL = "https://packagist.org/explore/popular.json?per_page=100";

interface Selection {
  date: string;
  source: string;
  lastDownloads: number;
  names: string[];
  abandoned: Record<string, { replacement?: string; kind?: "package" | "url" | "text" }>;
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function parseSelection(value: unknown, expected = 5000): Selection {
  if (
    !isObject(value) ||
    !isIsoDate(value.date) ||
    value.source !== PACKAGIST_TOP_URL ||
    !Number.isSafeInteger(value.lastDownloads) ||
    Number(value.lastDownloads) < 0 ||
    !Array.isArray(value.names) ||
    value.names.length !== expected ||
    !value.names.every((name) => typeof name === "string" && isComposerPackageName(name)) ||
    new Set(value.names).size !== expected ||
    !isObject(value.abandoned)
  ) {
    throw new ImporterError("Invalid Packagist download selection.");
  }
  const names = new Set(value.names);
  for (const [name, entry] of Object.entries(value.abandoned)) {
    if (
      !names.has(name) ||
      !isObject(entry) ||
      (entry.replacement === undefined
        ? entry.kind !== undefined
        : typeof entry.replacement !== "string" ||
          !entry.replacement.trim() ||
          !["package", "url", "text"].includes(String(entry.kind)) ||
          (entry.kind === "package" && !isComposerPackageName(entry.replacement)))
    ) {
      throw new ImporterError(`Invalid Packagist selection abandonment: ${name}.`);
    }
  }
  return value as unknown as Selection;
}

export async function getPackagistSelection(context: ImporterContext, pages = 50): Promise<Selection> {
  const names: string[] = [];
  let lastDownloads = 0;
  // Packagist ranks by weekly downloads. The displayed count is lifetime downloads, so it cannot sort these rows.
  for (let page = 1; page <= pages; page++) {
    const url = page === 1 ? PACKAGIST_TOP_URL : `${PACKAGIST_TOP_URL}&page=${page}`;
    const body = await fetchJson<unknown>(context, url, { accept: "application/json", redirect: "error" });
    if (!isObject(body) || !Array.isArray(body.packages) || body.packages.length !== 100) {
      throw new ImporterError(`Packagist page ${page} did not return 100 packages.`);
    }
    for (const entry of body.packages) {
      if (!isObject(entry) || typeof entry.name !== "string" || !Number.isSafeInteger(entry.downloads)) {
        throw new ImporterError(`Invalid package on Packagist page ${page}.`);
      }
      names.push(entry.name);
      lastDownloads = Number(entry.downloads);
    }
  }
  const index = await readPackagistIndex(context);
  const abandoned: Selection["abandoned"] = {};
  for (const name of names) {
    if (!index.has(name)) throw new ImporterError(`Packagist does not list ranked package ${name}.`);
    const flag = index.get(name);
    if (flag === undefined) continue;
    abandoned[name] = flag === true ? {} : { replacement: flag, kind: replacementKind(flag, index) };
  }
  return parseSelection(
    { date: isoDate(context.now), source: PACKAGIST_TOP_URL, lastDownloads, names, abandoned },
    pages * 100,
  );
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  let previousRequest = 0;
  const live = liveContext();
  const context: ImporterContext = {
    now: live.now,
    async fetchText(url, options) {
      await new Promise((resolve) => setTimeout(resolve, Math.max(0, 750 - (Date.now() - previousRequest))));
      previousRequest = Date.now();
      return live.fetchText(url, options);
    },
  };
  const path = process.argv[2] ?? PACKAGIST_SELECTION_FILE;
  await writeFile(path, `${JSON.stringify(await getPackagistSelection(context), null, 2)}\n`);
}
