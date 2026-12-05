import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { isIsoDate } from "../../../src/registry.js";
import { readPublic } from "../../coverage/top-flags.js";

export const HUB_SEARCH = "https://artifacthub.io/api/v1/packages/search";
export const HELM_PAGE_SIZE = 60;
const KEY = /^[a-z0-9][a-z0-9._-]*$/u;

export type HelmChart = [repository: string, name: string, stars: number];
export interface HelmSelection {
  checkedAt: string;
  repositories: Record<string, string>;
  charts: HelmChart[];
}

export function helmSearchPage(offset: number): string {
  return `${HUB_SEARCH}?kind=0&sort=stars&limit=${HELM_PAGE_SIZE}&offset=${offset}&deprecated=true`;
}

export function readHelmSelection(pages: readonly unknown[], checkedAt: string, count = 1000): HelmSelection {
  if (!isIsoDate(checkedAt)) throw new Error("Helm selection requires a real observation day.");
  const repositories = new Map<string, string>();
  const charts: HelmChart[] = [];
  const seen = new Set<string>();
  for (const page of pages) {
    const packages = (page as { packages?: unknown } | null)?.packages;
    if (!Array.isArray(packages)) throw new Error("Artifact Hub search response lacks packages.");
    for (const item of packages) {
      if (charts.length === count) break;
      const { name, stars, repository } = item ?? {};
      if (!KEY.test(name ?? "") || !KEY.test(repository?.name ?? "") || !Number.isSafeInteger(stars) || stars < 0) {
        throw new Error("Invalid chart name, repository name or star count in Artifact Hub search.");
      }
      if (repository.kind !== 0 || typeof repository.url !== "string")
        throw new Error("Expected a Helm repository URL.");
      const key = `${repository.name}/${name}`;
      if (seen.has(key)) throw new Error(`Artifact Hub repeated ${key}; refresh the pages from one ranked snapshot.`);
      if (charts.length && stars > charts.at(-1)![2]) throw new Error("Artifact Hub pages are out of star order.");
      if (repositories.has(repository.name) && repositories.get(repository.name) !== repository.url) {
        throw new Error(`Artifact Hub reported conflicting repository URLs for ${repository.name}.`);
      }
      repositories.set(repository.name, repository.url);
      seen.add(key);
      charts.push([repository.name, name, stars]);
    }
  }
  if (charts.length !== count) throw new Error(`Expected ${count} ranked Helm charts, found ${charts.length}.`);
  return { checkedAt, repositories: Object.fromEntries([...repositories].sort()), charts };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [checkedAt, output, ...paths] = process.argv.slice(2);
  if (!checkedAt || !output || !paths.length)
    throw new Error("Usage: helm-top <observed day> <output> <--refresh | search page files in order>");
  const pages: unknown[] = [];
  if (paths.length === 1 && paths[0] === "--refresh") {
    for (let offset = 0; offset < 1000; offset += HELM_PAGE_SIZE) {
      pages.push(JSON.parse((await readPublic(helmSearchPage(offset))).body));
    }
  } else {
    pages.push(...paths.map((path) => JSON.parse(readFileSync(path, "utf8"))));
  }
  writeFileSync(output, `${JSON.stringify(readHelmSelection(pages, checkedAt), null, 2)}\n`);
}
