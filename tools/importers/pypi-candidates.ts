import { spawnSync } from "node:child_process";
import type { Importer, ImporterContext } from "./types.js";
import { fetchJson } from "./types.js";

/**
 * Additional projects both PyPI importers watch alongside the committed download ranking.
 * The Simple API reports individual project statuses and has no list of inactive projects.
 *
 * Add the project name as published. Projects that are still active produce no rule, so the importer
 * lists them in its notes and they can be removed. Keep the list sorted.
 */
export const PYPI_CANDIDATES: readonly string[] = ["PIL", "argparse", "enum", "google-cloud", "pathlib", "typing"];

interface ProjectRelease {
  info?: { name?: unknown; requires_dist?: unknown };
}

export const PYPI_SUPPORTED_PYTHON = ["3.11", "3.12", "3.13", "3.14"] as const;

export async function discoverPypiCandidates(
  seeds: readonly string[],
  context: ImporterContext,
  pythonVersions: readonly string[] = PYPI_SUPPORTED_PYTHON,
) {
  const { normalizeProject } = await import("./pypi.js");
  const { pypiJsonUrl } = await import("./pypi-inactive.js");
  const parents = new Map<string, string>();
  const names = [...new Set(seeds.map(normalizeProject))];
  const known = new Set(names);

  // Process breadth-first in stable batches, so the recorded parent is reproducible.
  for (let offset = 0; offset < names.length; ) {
    const batch = names.slice(offset, offset + 250);
    const requirements: string[][] = [];
    for (const name of batch) {
      try {
        const { info } = await fetchJson<ProjectRelease>(context, pypiJsonUrl(name));
        if (typeof info?.name !== "string" || normalizeProject(info.name) !== name) {
          throw new Error(`Invalid dependency metadata at ${pypiJsonUrl(name)}.`);
        }
        requirements.push(
          Array.isArray(info.requires_dist)
            ? info.requires_dist.filter((entry): entry is string => typeof entry === "string")
            : [],
        );
      } catch (error) {
        if (!/HTTP 404\b/u.test((error as Error).message)) throw error;
        requirements.push([]);
      }
    }
    const parser = spawnSync("python3", ["tools/importers/pypi-requirements.py"], {
      input: JSON.stringify([pythonVersions, requirements]),
      encoding: "utf8",
      maxBuffer: 8 * 1024 * 1024,
    });
    if (parser.error) throw parser.error;
    if (parser.status !== 0) throw new Error(`PyPI requirement parsing failed: ${parser.stderr.trim()}`);
    const dependencies = JSON.parse(parser.stdout) as string[][];
    for (const [index, projects] of dependencies.entries()) {
      for (const name of projects) {
        if (!known.has(name)) {
          known.add(name);
          names.push(name);
          parents.set(name, batch[index]!);
        }
      }
    }
    offset += batch.length;
  }
  return { names, parents };
}

export async function rankedPypiImporter(
  id: "pypi-status" | "pypi-inactive",
  ranked: readonly string[],
): Promise<Importer> {
  const { pypiStatus } = await import("./pypi.js");
  const { pypiInactive } = await import("./pypi-inactive.js");
  const importer = id === "pypi-status" ? pypiStatus : pypiInactive;
  return {
    ...importer(),
    async import(context) {
      const { names, parents } = await discoverPypiCandidates([...PYPI_CANDIDATES, ...ranked], context);
      const result = await importer(names).import(context);
      return { ...result, dependencyParents: Object.fromEntries(parents) };
    },
  };
}
