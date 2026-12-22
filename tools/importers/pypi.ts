import { fetchJson } from "./types.js";
import type { DraftRule, Importer, ImporterContext } from "./types.js";
import { PYPI_CANDIDATES } from "./pypi-candidates.js";

export const SIMPLE_JSON = "application/vnd.pypi.simple.v1+json";
const SPEC_URL = "https://packaging.python.org/specifications/project-status-markers/";

/** A project name as PyPI allows it: letters and digits, with `. _ -` between them. */
export const PYPI_NAME = /^[A-Za-z0-9](?:[A-Za-z0-9._-]*[A-Za-z0-9])?$/;

/** PEP 503 normalization: the form PyPI uses in URLs. */
export const normalizeProject = (name: string) => name.toLowerCase().replace(/[-_.]+/g, "-");
export const simpleUrl = (name: string) => `https://pypi.org/simple/${normalizeProject(name)}/`;

interface ProjectDetail {
  name?: string;
  meta?: { "api-version"?: string };
  "project-status"?: { status?: string; reason?: string };
}

// Each status, in the words of PEP 792, mapped to the lifecycle event it means for someone who depends on the project.
const STATUSES: Record<string, { event: DraftRule["event"]; severity: DraftRule["severity"]; meaning: string }> = {
  archived: {
    event: "end-of-life",
    severity: "medium",
    meaning: "the project does not expect to be updated in the future",
  },
  deprecated: {
    event: "deprecated",
    severity: "medium",
    meaning: "the project is considered obsolete and may have been superseded by another project",
  },
  quarantined: {
    event: "removed",
    severity: "critical",
    meaning: "the project is considered generally unsafe for use, and the index no longer offers its files",
  },
};

export function orderedPypiCandidates(names: readonly string[]): string[] {
  const projects = new Map<string, string>();
  for (const name of names) {
    const slug = normalizeProject(name);
    if (!projects.has(slug)) projects.set(slug, name);
  }
  return [...projects.values()].sort();
}

async function readProject(context: ImporterContext, name: string): Promise<ProjectDetail> {
  const url = simpleUrl(name);
  const detail = await fetchJson<ProjectDetail>(context, url, { accept: SIMPLE_JSON });
  if (typeof detail?.name !== "string" || normalizeProject(detail.name) !== normalizeProject(name)) {
    throw new Error(`Unexpected project name at ${url}.`);
  }
  return detail;
}

export async function readPypiStatus(context: ImporterContext, name: string): Promise<string | undefined> {
  const status = (await readProject(context, name))["project-status"]?.status;
  if (status !== undefined && typeof status !== "string") {
    throw new Error(`Invalid project status at ${simpleUrl(name)}.`);
  }
  return status;
}

export function pypiStatus(names: readonly string[] = PYPI_CANDIDATES): Importer {
  return {
    id: "pypi-status",
    ecosystem: "python",
    description: "PyPI projects that are archived, deprecated, or quarantined, from PEP 792 project status markers",
    sources: [
      { title: "Project status markers", url: SPEC_URL },
      { title: "PyPI Simple API", url: "https://pypi.org/simple/" },
    ],

    async import(context) {
      const rules: DraftRule[] = [];
      const notes: string[] = [];
      const observedPurls: string[] = [];
      const active: string[] = [];
      const curated = new Set(PYPI_CANDIDATES.map(normalizeProject));
      let activeCount = 0;
      const unreported: string[] = [];

      for (const name of orderedPypiCandidates(names)) {
        if (!PYPI_NAME.test(name)) {
          notes.push(`Skipped ${name}: not a valid PyPI project name.`);
          continue;
        }
        let detail: ProjectDetail;
        try {
          detail = await readProject(context, name);
        } catch (error) {
          if (/^(?:PyPI|Registry) scan paused:/u.test((error as Error).message)) throw error;
          if (/HTTP 404/.test((error as Error).message)) {
            notes.push(`Skipped ${name}: not found on PyPI.`);
            continue;
          }
          notes.push(`Skipped ${name}: ${(error as Error).message}`);
          continue;
        }

        const status = detail["project-status"]?.status;
        const purl = `pkg:pypi/${normalizeProject(name)}`;
        if (status === undefined || status === "active" || Object.hasOwn(STATUSES, status)) observedPurls.push(purl);
        if (status === undefined) {
          unreported.push(name);
          continue;
        }
        const known = STATUSES[status];
        if (!known) {
          if (status === "active") {
            activeCount++;
            if (curated.has(normalizeProject(name))) active.push(name);
          } else notes.push(`Skipped ${name}: unknown project status "${status}".`);
          continue;
        }

        const reason = detail["project-status"]?.reason?.replace(/\s+/g, " ").trim();
        const slug = normalizeProject(name);
        rules.push({
          id: `python.package.${slug}.${status}`,
          ecosystem: "python",
          purl,
          vers: "vers:pypi/*",
          event: known.event,
          title: `${name} is ${status} on PyPI`,
          summary: `PyPI marks ${name} as ${status}: ${known.meaning}.${reason ? ` Reason given: "${reason.length > 200 ? `${reason.slice(0, 199).trimEnd()}…` : reason}"` : ""}`,
          severity: known.severity,
          sources: [
            { title: `${name} on PyPI`, url: `https://pypi.org/project/${slug}/` },
            { title: `${name} project status (PyPI Simple API)`, url: simpleUrl(name) },
            { title: "Project status markers (PEP 792)", url: SPEC_URL },
          ],
          "x-python": { kind: "package", package: name },
        });
      }

      if (activeCount > active.length)
        notes.push(`Active ranked projects with no rule: ${activeCount - active.length}.`);
      if (active.length > 0)
        notes.push(`Active, so no rule (remove them from PYPI_CANDIDATES if they stay active): ${active.join(", ")}.`);
      if (unreported.length > 0) notes.push(`PyPI reported no project status for: ${unreported.join(", ")}.`);
      return { rules, notes, observedPurls };
    },
  };
}

export const pypiStatusImporter = pypiStatus();
