import { normalizeProject, orderedPypiCandidates, PYPI_NAME, readPypiStatus, simpleUrl } from "./pypi.js";
import { PYPI_CANDIDATES } from "./pypi-candidates.js";
import { fetchJson, type DraftRule, type Importer, type ImporterContext } from "./types.js";

export const INACTIVE = "Development Status :: 7 - Inactive";
const NOTICE = /^(?:DEPRECATED(?=[:!\s]|$)|\[DEPRECATED\]|Deprecated:|This project is no longer maintained\b)/u;
const SUCCESSOR =
  /\b(?:use\s+[`'"]?([a-z0-9](?:[a-z0-9._-]*[a-z0-9])?)[`'"]?(?:\s+package)?\s+instead\b|(?:superseded by|replaced by|migrate to)\s+[`'"]?([a-z0-9](?:[a-z0-9._-]*[a-z0-9])?)(?=[`'"]?\s*(?:[.!;,)]|$)))/giu;

export const pypiJsonUrl = (name: string) => `https://pypi.org/pypi/${normalizeProject(name)}/json`;

interface ProjectRelease {
  info?: { name?: unknown; classifiers?: unknown; summary?: unknown; version?: unknown };
  urls?: { upload_time_iso_8601?: unknown }[];
}

export interface InactiveEvidence {
  version: string;
  uploadedAt?: string;
  classifier: boolean;
  notice?: string;
}

export async function readPypiInactive(context: ImporterContext, name: string): Promise<InactiveEvidence> {
  return parsePypiInactive(await fetchJson<ProjectRelease>(context, pypiJsonUrl(name)), name);
}

export function parsePypiInactive(project: ProjectRelease, name: string): InactiveEvidence {
  const { info } = project;
  if (
    typeof info?.name !== "string" ||
    normalizeProject(info.name) !== normalizeProject(name) ||
    typeof info.version !== "string" ||
    !info.version
  ) {
    throw new Error(`Invalid latest-release metadata at ${pypiJsonUrl(name)}.`);
  }
  // The first file's timestamp describes the release upload, never an effective deprecation date.
  const dates = (Array.isArray(project.urls) ? project.urls : [])
    .map((file) => file?.upload_time_iso_8601)
    .filter((date): date is string => typeof date === "string" && Number.isFinite(Date.parse(date)))
    .sort((left, right) => Date.parse(left) - Date.parse(right));
  return {
    version: info.version,
    ...(dates[0] && { uploadedAt: new Date(dates[0]).toISOString().slice(0, 10) }),
    classifier: Array.isArray(info.classifiers) && info.classifiers.includes(INACTIVE),
    ...(typeof info.summary === "string" && NOTICE.test(info.summary) && { notice: info.summary }),
  };
}

async function successor(context: ImporterContext, name: string, notice?: string): Promise<string | undefined> {
  for (const match of notice?.matchAll(SUCCESSOR) ?? []) {
    const target = normalizeProject((match[1] ?? match[2])!);
    if (!PYPI_NAME.test(target) || target === name) continue;
    try {
      const project = await fetchJson<ProjectRelease>(context, pypiJsonUrl(target));
      if (typeof project.info?.name === "string" && normalizeProject(project.info.name) === target) return target;
      throw new Error(`Invalid successor metadata at ${pypiJsonUrl(target)}.`);
    } catch (error) {
      if (/^(?:PyPI|Registry) scan paused:/u.test((error as Error).message)) throw error;
      if (!/HTTP 404\b/u.test((error as Error).message)) throw error;
    }
  }
  return undefined;
}

export function pypiInactive(names: readonly string[] = PYPI_CANDIDATES): Importer {
  return {
    id: "pypi-inactive",
    ecosystem: "python",
    description: "PyPI projects with an explicit Inactive release classifier or deprecation notice",
    sources: [{ title: "PyPI JSON API", url: "https://docs.pypi.org/api/json/" }],
    async import(context) {
      const rules: DraftRule[] = [];
      const notes: string[] = [];
      const observedPurls: string[] = [];
      for (const name of orderedPypiCandidates(names)) {
        if (!PYPI_NAME.test(name)) {
          notes.push(`Skipped ${name}: not a valid PyPI project name.`);
          continue;
        }
        const slug = normalizeProject(name);
        const url = pypiJsonUrl(slug);
        try {
          const evidence = await readPypiInactive(context, slug);
          const purl = `pkg:pypi/${slug}`;
          if (!evidence.classifier && !evidence.notice) {
            observedPurls.push(purl);
            continue;
          }
          const status = await readPypiStatus(context, slug);
          if (status === undefined || ["active", "archived", "deprecated", "quarantined"].includes(status)) {
            observedPurls.push(purl);
          }
          if (status !== undefined && status !== "active") {
            notes.push(`Skipped ${slug}: PyPI Simple reported "${status}"; use its project status first.`);
            continue;
          }
          let target: string | undefined;
          try {
            target = await successor(context, slug, evidence.notice);
          } catch (error) {
            if (/^(?:PyPI|Registry) scan paused:/u.test((error as Error).message)) throw error;
            notes.push(`Could not verify the successor for ${slug}: ${(error as Error).message}`);
          }
          rules.push({
            id: `python.package.${slug}.deprecated`,
            ecosystem: "python",
            purl,
            vers: "vers:pypi/*",
            event: "deprecated",
            title: `${slug} is deprecated on PyPI`,
            summary: evidence.notice ?? `PyPI lists ${slug} ${evidence.version} as Development Status :: 7 - Inactive.`,
            severity: "medium",
            confidence: evidence.classifier ? "likely" : "tentative",
            confidenceNote: evidence.classifier
              ? "PyPI lists the Inactive release classifier without an effective date. The draft awaits review."
              : "The package summary contains an explicit notice without an index marker or Inactive classifier.",
            sources: [
              { title: `${slug} on PyPI`, url: `https://pypi.org/project/${slug}/` },
              { title: `${slug} latest release metadata`, url },
            ],
            "x-python": { kind: "package", package: slug },
            "x-pypi": { evidence, statusUrl: simpleUrl(slug) },
            ...(target && { replacements: [{ purl: `pkg:pypi/${target}`, name: target, kind: "successor" }] }),
          });
        } catch (error) {
          if (/^(?:PyPI|Registry) scan paused:/u.test((error as Error).message)) throw error;
          notes.push(`Skipped ${slug}: ${(error as Error).message}`);
        }
      }
      return { rules, notes, observedPurls };
    },
  };
}

export const pypiInactiveImporter = pypiInactive();
