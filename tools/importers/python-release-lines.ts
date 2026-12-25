/** Ended Wagtail, Ansible and Celery release lines, read from each project's own policy page. */
import type { RegistryV2Rule } from "../../src/registry.js";
import { locate, tableLabels } from "../vendor-drift/extract.js";
import { isoDate } from "./canonical.js";
import { supportTable } from "./security-md.js";
import type { DraftRule, Importer } from "./types.js";

export const WAGTAIL_URL = "https://github.com/wagtail/wagtail/wiki/Release-schedule";
export const ANSIBLE_URL =
  "https://docs.ansible.com/projects/ansible/latest/reference_appendices/release_and_maintenance.html";
export const CELERY_URL =
  "https://raw.githubusercontent.com/celery/celery/3639a8ca3879c557f65c63dc8a1498b5b56ea5a5/SECURITY.md";

const TITLES: Record<string, string> = {
  [WAGTAIL_URL]: "Wagtail release schedule",
  [ANSIBLE_URL]: "Ansible releases and maintenance",
  [CELERY_URL]: "Celery security policy: supported versions",
};

const PUBLISHERS: Record<string, string> = {
  [WAGTAIL_URL]: "Wagtail",
  [ANSIBLE_URL]: "Ansible",
  [CELERY_URL]: "Celery",
};

type Line = {
  id: string;
  name: string;
  vers: string;
  event: RegistryV2Rule["event"];
  url: string;
  title: string;
  summary: string;
  replacement: string;
  target: [name: string, vers: string, label: string];
  end?: { iso: string; precision: string };
};

const next = (line: string) => line.replace(/\d+$/u, (part) => String(Number(part) + 1));
const range = (line: string) => `vers:pypi/>=${line}|<${next(line)}`;
const lastDay = (month: string) =>
  new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0)).toISOString().slice(0, 10);
const day = (end: NonNullable<Line["end"]>) => (end.precision === "month" ? lastDay(end.iso) : end.iso);
const written = ({ iso, precision }: NonNullable<Line["end"]>) =>
  new Date(`${iso.slice(0, 7)}-${iso.slice(8) || "01"}T00:00:00Z`).toLocaleDateString("en-GB", {
    timeZone: "UTC",
    year: "numeric",
    month: "long",
    ...(precision === "month" ? {} : { day: "numeric" }),
  }) + (precision === "month" ? " (month precision; no day is published)" : "");
const when = (end: NonNullable<Line["end"]>) => `${end.precision === "month" ? "in" : "on"} ${written(end)}`;

function rows(body: string, lineHeader: string, dateHeader: string) {
  const targets = tableLabels(body, lineHeader, dateHeader).map((line) => ({ ruleId: "", line }));
  const found = locate(body, { kind: "html-table", lineHeader, dateHeader, targets });
  if (!found.length) throw new Error(`No ${lineHeader} / ${dateHeader} table`);
  return found.flatMap((match) =>
    "dates" in match && match.dates ? [{ target: match.target, block: match.block!, dates: match.dates }] : [],
  );
}

function wagtail(body: string): Line[] {
  return rows(body, "Version", "Security support").flatMap(({ target, dates }) => {
    const line = target.line.replace(/ LTS$/u, "");
    const end = dates[0];
    if (!end) return [];
    return {
      id: `python.package.wagtail-${line}.end-of-support`,
      name: "wagtail",
      vers: range(line),
      event: "end-of-support" as const,
      url: WAGTAIL_URL,
      title: `Wagtail ${line} is out of support`,
      summary: `The Wagtail release schedule ends security support for the ${line} series ${when(end)}.`,
      replacement: "Wagtail 7.4 LTS or a newer supported release",
      target: ["wagtail", "vers:pypi/>=7.4", "Wagtail 7.4 LTS or newer"],
      end,
    };
  });
}

function ansible(body: string): Line[] {
  const core = rows(body, "Version", "End Of Life").flatMap(({ target: { line }, dates }): Line[] => {
    const end = dates[0];
    if (!end) return [];
    const name = line === "2.9" ? "ansible" : line === "2.10" ? "ansible-base" : "ansible-core";
    return [
      {
        id: `python.package.${name}-${line}.eol`,
        name,
        vers: range(line),
        event: "end-of-life",
        url: ANSIBLE_URL,
        title: `${name} ${line} is end-of-life`,
        summary: `The Ansible support matrix lists ${line} with end of life ${when(end)}.`,
        replacement: "A maintained ansible-core release",
        target: ["ansible-core", range("2.22"), "ansible-core 2.22"],
        end,
      },
    ];
  });
  const community = rows(body, "Ansible Community Package Release", "Status").flatMap(({ target, block }): Line[] => {
    if (!block.endsWith("Unmaintained (end of life)")) return [];
    const line = target.line.replace(/(\.x)? Changelogs$/u, "");
    return [
      {
        id: `python.package.ansible-${line}.eol`,
        name: "ansible",
        vers: range(line),
        event: "end-of-life",
        url: ANSIBLE_URL,
        title: `Ansible community package ${line} is end-of-life`,
        summary: `Ansible lists the ${line} community package as unmaintained (end of life) and states no end date.`,
        replacement: "A maintained Ansible community package release",
        target: ["ansible", range("15"), "Ansible 15"],
      },
    ];
  });
  return [...core, ...community];
}

function celery(body: string): Line[] {
  const table = supportTable(body);
  if (table.reason) throw new Error(`Celery security policy: ${table.reason}`);
  return table.rows
    .filter((row) => !row.supported)
    .map(({ label }) => {
      const older = label.startsWith("<");
      const line = older ? "4-and-older" : label.replace(/\.x$/u, "");
      return {
        id: `python.package.celery-${line}.end-of-support`,
        name: "celery",
        vers: older ? `vers:pypi/<${label.replace(/^< */u, "")}` : range(line),
        event: "end-of-support",
        url: CELERY_URL,
        title: `Celery ${older ? "before 5.0" : line} is not supported`,
        summary: `The Celery security policy marks ${older ? "versions before 5.0" : `the ${line} series`} as not supported and states no end date.`,
        replacement: "Celery 5.4 or newer",
        target: ["celery", "vers:pypi/>=5.4", "Celery 5.4 or newer"],
      };
    });
}

export const pythonReleaseLines: Importer = {
  id: "python-release-lines",
  ecosystem: "python",
  description: "Ended Wagtail, Ansible and Celery release lines from each project's policy page",
  sources: Object.entries(TITLES).map(([url, title]) => ({ url, title })),
  async import(context) {
    const today = isoDate(context.now);
    const lines = [
      ...wagtail(await context.fetchText(WAGTAIL_URL)),
      ...ansible(await context.fetchText(ANSIBLE_URL)),
      ...celery(await context.fetchText(CELERY_URL)),
    ].filter(({ end }) => !end || day(end) < today);
    const rules = lines.map(
      ({ name, url, end, target: [other, vers, label], ...line }): DraftRule => ({
        id: line.id,
        ecosystem: "python",
        purl: `pkg:pypi/${name}`,
        vers: line.vers,
        event: line.event,
        title: line.title,
        summary: line.summary,
        severity: "high",
        replacement: line.replacement,
        replacements: [{ purl: `pkg:pypi/${other}`, vers, name: label, kind: "upgrade" }],
        ...(end
          ? { deadline: day(end), ...(end.precision === "month" ? { endOfLifeMonth: end.iso } : {}) }
          : { noDeadline: { reason: "vendor-gives-no-date", source: url, checkedAt: today } }),
        singleSource: {
          reason: "sole-publisher",
          note: `The ${PUBLISHERS[url]} maintainers alone publish this schedule.`,
        },
        sources: [{ title: TITLES[url]!, url }],
        "x-python": { kind: "package", package: name },
      }),
    );
    return { rules, notes: [] };
  },
};
