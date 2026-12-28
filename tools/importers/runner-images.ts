import { createHash } from "node:crypto";
import { isIsoDate } from "../../src/registry.js";
import { isoDate } from "./canonical.js";
import { fetchJson } from "./types.js";
import type { DraftRule, Importer } from "./types.js";

export const RUNNER_IMAGES_README_URL = "https://raw.githubusercontent.com/actions/runner-images/main/README.md";
const README_PAGE = "https://github.com/actions/runner-images#available-images";
const REPO = "actions/runner-images";
const GITHUB_JSON = "application/vnd.github+json";

const MONTHS = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

/** "November 2nd, 2026" → "2026-11-02". */
export function parseLongDate(text: string): string | undefined {
  const match = /\b([A-Z][a-z]+)\s+(\d{1,2})(?:st|nd|rd|th)?,\s*(\d{4})\b/.exec(text);
  const month = match ? MONTHS.indexOf(match[1]!) : -1;
  if (!match || month < 0) return undefined;
  const date = `${match[3]}-${String(month + 1).padStart(2, "0")}-${match[2]!.padStart(2, "0")}`;
  return isIsoDate(date) ? date : undefined;
}

interface ImageRow {
  image: string;
  labels: string[];
  /** The announcement issue the README links from a `deprecated` badge, if any. */
  issue: number | undefined;
}

/** The rows of the "Available Images" table in the runner-images README. */
export function parseImageTable(readme: string): ImageRow[] {
  const section = /^## Available Images\s*$([\s\S]*?)(?=^#{1,3} )/m.exec(readme)?.[1] ?? "";
  const rows: ImageRow[] = [];
  for (const line of section.split("\n")) {
    if (!line.startsWith("|") || /^\|\s*-/.test(line) || /^\|\s*Image\s*\|/.test(line)) continue;
    const cells = line
      .split("|")
      .slice(1, -1)
      .map((cell) => cell.trim());
    if (cells.length < 3) continue;
    const [first = "", , labelCell = ""] = cells;
    rows.push({
      image: first.split(/\[|<br>/)[0]!.trim(),
      labels: [...labelCell.matchAll(/`([^`]+)`/g)].map((match) => match[1]!),
      issue:
        Number(
          /\[!\[deprecated\][^\]]*\]\(https:\/\/github\.com\/actions\/runner-images\/issues\/(\d+)\)/.exec(first)?.[1],
        ) || undefined,
    });
  }
  return rows;
}

interface Announcement {
  number: number;
  title: string;
  body: string;
}

interface ReviewedAnnouncement {
  issue: number;
  labels: string[];
  // A dated historical interpretation is valid only for the exact reviewed body.
  bodySha256?: string;
  deadline?: string;
  reason?: string;
  additionalSources?: DraftRule["sources"];
  labelSources?: Record<string, DraftRule["sources"]>;
  // Labels the announcement tells users to move to, without the ones retired since.
  replacements?: string[];
  alternatives?: string[];
  // The one label a workflow can be rewritten to, keyed by retiring label; none when the sources name no match.
  replacement?: Record<string, string>;
  // For a notice that names different moves per label; a label left out gets none.
  byLabel?: Record<string, { replacements: string[]; alternatives?: string[] }>;
}

const reviewedAnnouncements: readonly ReviewedAnnouncement[] = [
  {
    issue: 3287,
    replacement: { "ubuntu-16.04": "ubuntu-latest" },
    replacements: ["ubuntu-latest"],
    labels: ["ubuntu-16.04"],
    deadline: "2021-09-20",
    bodySha256: "33074468d9996e1a637ceda8530ff62e437a4b58c2e50ee842ef77e431132f66",
  },
  {
    issue: 5238,
    replacement: { "windows-2016": "windows-2022 or later" },
    replacements: ["windows-latest", "windows-2022"],
    labels: ["windows-2016"],
  },
  {
    issue: 5583,
    replacement: { "macos-10.15": "macos-latest" },
    replacements: ["macos-latest"],
    labels: ["macos-10.15"],
  },
  {
    issue: 6002,
    replacement: { "ubuntu-18.04": "ubuntu-latest" },
    replacements: ["ubuntu-latest", "ubuntu-22.04"],
    labels: ["ubuntu-18.04"],
    deadline: "2023-04-03",
    bodySha256: "f55a9030cf8dbc0d3724229fbf4a19bc179fa042f794a4be77a088fe1315f60b",
    additionalSources: [
      {
        title: "Runner Images maintainer confirmation of the Ubuntu 18.04 shutdown",
        url: "https://github.com/actions/runner-images/issues/6002#issuecomment-1494311734",
      },
    ],
  },
  {
    issue: 10097,
    replacement: { "macos-11": "macos-latest" },
    replacements: ["macos-latest"],
    labels: ["macos-11"],
    deadline: "2024-06-28",
    bodySha256: "a5081462b4d9629fcbc9b368bf375a05685b8209fb541782aa30e4d739c7d7e8",
    additionalSources: [
      {
        title: "GitHub Changelog: macOS 11 removal on June 28, 2024",
        url: "https://github.blog/changelog/2024-05-20-actions-upcoming-changes-to-github-hosted-macos-runners/#macos-11-deprecation-and-removal",
      },
      {
        title: "Runner Images maintainer confirms macOS 11 deprecation completed",
        url: "https://github.com/actions/runner-images/issues/10097#issuecomment-2210754157",
      },
      {
        title: "python-casacore reports the macos-11 runner stopped on June 28, 2024",
        url: "https://github.com/casacore/python-casacore/pull/271",
      },
    ],
  },
  {
    issue: 10721,
    replacement: { "macos-12": "macos-latest" },
    replacements: ["macos-latest", "macos-15"],
    labels: ["macos-12"],
  },
  {
    issue: 11101,
    replacement: { "ubuntu-20.04": "ubuntu-24.04 or later" },
    replacements: ["ubuntu-latest", "ubuntu-22.04", "ubuntu-24.04"],
    labels: ["ubuntu-20.04"],
  },
  {
    issue: 12045,
    replacement: { "windows-2019": "windows-2022 or later" },
    replacements: ["windows-2022", "windows-2025"],
    labels: ["windows-2019"],
  },
  {
    issue: 13046,
    replacement: { "macos-13": "macos-15-intel" },
    replacements: ["macos-latest", "macos-15"],
    alternatives: ["macos-15-intel"],
    labels: ["macos-13"],
    // GitHub Actions was still issuing deprecation warnings on December 8, 2025 before reporting retirement that day.
    deadline: "2025-12-08",
    bodySha256: "bf0d9c630b17a3b286174a328fcd07659ccf3548c2938f0b6b31620d9a43f0f5",
  },
  {
    issue: 13518,
    replacement: { "macos-14": "macos-26 or later", "macos-14-xlarge": "macos-26-xlarge" },
    replacements: ["macos-latest", "macos-15", "macos-26"],
    labels: ["macos-14", "macos-14-large", "macos-14-xlarge"],
    byLabel: {
      "macos-14": { replacements: ["macos-latest", "macos-15", "macos-26"] },
      "macos-14-large": { replacements: ["macos-latest", "macos-15", "macos-26"] },
      "macos-14-xlarge": { replacements: ["macos-15-xlarge", "macos-26-xlarge"] },
    },
    labelSources: {
      "macos-14-xlarge": [
        {
          title: "GitHub Changelog: macOS 14 runner image retirement",
          url: "https://github.blog/changelog/2026-10-01-github-actions-macos-14-runner-image-retirement/",
        },
      ],
    },
  },
  {
    issue: 14254,
    replacement: { "ubuntu-22.04": "ubuntu-24.04 or later", "ubuntu-22.04-arm": "ubuntu-24.04-arm or later" },
    labels: ["ubuntu-22.04", "ubuntu-22.04-arm"],
    byLabel: {
      "ubuntu-22.04": { replacements: ["ubuntu-24.04", "ubuntu-26.04", "ubuntu-latest"] },
      "ubuntu-22.04-arm": { replacements: ["ubuntu-24.04-arm", "ubuntu-26.04-arm"] },
    },
  },
  {
    issue: 15456,
    replacement: { "macos-15": "macos-26 or later", "macos-15-xlarge": "macos-26-xlarge" },
    labels: ["macos-15", "macos-15-intel", "macos-15-large", "macos-15-xlarge"],
    byLabel: {
      "macos-15": { replacements: ["macos-26", "macos-latest"], alternatives: ["xcode-27"] },
      "macos-15-xlarge": { replacements: ["macos-26-xlarge"], alternatives: ["xcode-27-xlarge"] },
    },
  },
];

const labelPattern = /^(?:ubuntu|macos|windows|xcode)-[0-9][a-z0-9.-]*$/;
const section = (body: string, heading: string) =>
  new RegExp(`^###\\s*${heading}\\s*$([\\s\\S]*?)(?=^### |(?![\\s\\S]))`, "im").exec(body)?.[1]?.trim() ?? "";

function readDay(text: string): string | undefined {
  const iso = /\b\d{4}-\d{2}-\d{2}\b/.exec(text)?.[0];
  const short = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(text.trim());
  const day = iso ?? (short && `${short[3]}-${short[1]!.padStart(2, "0")}-${short[2]!.padStart(2, "0")}`);
  return day && isIsoDate(day) ? day : parseLongDate(text);
}

/** A date qualified for GitHub Actions wins over a general or Azure-only date. */
export function runnerRetirementDate(body: string): string | undefined {
  const lines = section(body, "Target date")
    .replace(/~~[^~]+~~|(?<!~)~[^~]+~/g, "")
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);
  const github = lines.filter((line) => /^GitHub(?: Actions)?(?:\s*\([^)]*\))?\s*[:-]/i.test(line));
  const general = lines.flatMap((line, index) => {
    const named = /^(?:-\s*)?(?:Final )?Retirement(?:\s+date)?(?:\s*\([^)]*\))?:\s*(.*)$/i.exec(line);
    if (named) return [named[1] || lines[index + 1] || ""];
    return lines.length === 1 && /^(?:[0-9]|[A-Z][a-z]+\s+[0-9])/u.test(line) ? [line] : [];
  });
  const dates = new Set((github.length > 0 ? github : general).map(readDay).filter((day) => day !== undefined));
  return dates.size === 1 ? dates.values().next().value : undefined;
}

export const runnerPurl = (label: string) => `pkg:generic/github-runner/${label}`;

export interface RunnerAnnouncementStatus {
  issue: number;
  label: string;
  deadline?: string;
  reason?: string;
}

async function collectRunnerAnnouncements(
  context: Parameters<Importer["import"]>[0],
  reviewed: readonly ReviewedAnnouncement[],
): Promise<{ rows: RunnerAnnouncementStatus[]; responses: Map<number, Announcement> }> {
  const readme = await context.fetchText(RUNNER_IMAGES_README_URL);
  const table = parseImageTable(readme);
  if (table.length === 0)
    throw new Error("The runner-images README has no Available Images table this importer can read.");

  const byIssue = new Map<number, ReviewedAnnouncement>(
    reviewed.map((entry) => [entry.issue, { ...entry, labels: [...entry.labels] }]),
  );
  for (const { issue, labels } of table) {
    if (issue === undefined) continue;
    const entry = byIssue.get(issue);
    if (entry) entry.labels.push(...labels);
    else byIssue.set(issue, { issue, labels: [...labels] });
  }
  const responses = new Map<number, Announcement>();
  const rows: RunnerAnnouncementStatus[] = [];
  for (const [issue, entry] of [...byIssue].sort(([left], [right]) => left - right)) {
    const announcement = await fetchJson<Announcement>(
      context,
      `https://api.github.com/repos/${REPO}/issues/${issue}`,
      {
        accept: GITHUB_JSON,
        redirect: "same-origin",
      },
    );
    if (
      announcement.number !== issue ||
      typeof announcement.title !== "string" ||
      typeof announcement.body !== "string"
    )
      throw new Error(`Invalid runner announcement #${issue}.`);
    responses.set(issue, announcement);
    const deadline = entry.deadline
      ? createHash("sha256").update(announcement.body).digest("hex") === entry.bodySha256
        ? entry.deadline
        : undefined
      : runnerRetirementDate(announcement.body);
    const supportsGitHub =
      entry.deadline !== undefined ||
      /-\s*\[x\]\s*GitHub Actions/i.test(section(announcement.body, "Platforms affected")) ||
      /GitHub Actions/.test(section(announcement.body, "Breaking changes"));
    const reason =
      entry.reason ??
      (entry.bodySha256 && !deadline
        ? "The reviewed announcement body changed. Verify the retirement date again."
        : undefined) ??
      (!supportsGitHub
        ? "The announcement does not verify GitHub Actions as an affected platform."
        : !deadline
          ? "The announcement has no unambiguous GitHub Actions retirement day."
          : undefined);
    for (const label of [...new Set(entry.labels)].filter((label) => labelPattern.test(label)).sort())
      rows.push({ issue, label, ...(reason ? { reason } : { deadline: deadline! }) });
  }
  return { rows, responses };
}

export function createRunnerImagesImporter(reviewed = reviewedAnnouncements): Importer {
  return {
    id: "runner-images",
    ecosystem: "github-actions",
    description: "GitHub-hosted runner labels with an announced retirement date",
    sources: [{ title: "GitHub-hosted runner images", url: README_PAGE }],
    async import(context) {
      const today = isoDate(context.now);
      const { rows, responses } = await collectRunnerAnnouncements(context, reviewed);
      const rules: DraftRule[] = [];
      const notes: string[] = [];
      for (const { issue, label, deadline, reason } of rows) {
        if (reason || !deadline) {
          notes.push(`${label} (#${issue}): ${reason}`);
          continue;
        }
        // Reissued announcements must cite one retirement day per label.
        const existing = rules.find((rule) => rule.purl === runnerPurl(label));
        if (existing) {
          if (existing.deadline !== deadline) throw new Error(`Conflicting retirement dates for ${label}.`);
          continue;
        }
        const retired = deadline <= today;
        const entry = reviewed.find((item) => item.issue === issue);
        const moves = entry?.byLabel ? entry.byLabel[label] : entry;
        const replacements = [
          ...(moves?.replacements ?? []).map((name) => ({ purl: runnerPurl(name), name, kind: "successor" as const })),
          ...(moves?.alternatives ?? []).map((name) => ({
            purl: runnerPurl(name),
            name,
            kind: "alternative" as const,
          })),
        ];
        rules.push({
          id: `github-actions.runner.${label.replaceAll(".", "-")}`,
          ecosystem: "github-actions",
          purl: runnerPurl(label),
          vers: "vers:semver/*",
          event: retired ? "removed" : "scheduled-end-of-life",
          title: `GitHub Actions runner ${label} is ${retired ? "retired" : "scheduled for removal"}`,
          summary: `GitHub's announcement dates the retirement of the ${label} hosted runner label to ${deadline}.`,
          severity: retired ? "high" : "low",
          deadline,
          confidence: "likely",
          confidenceNote: "The retirement date comes from one GitHub announcement for this exact runner label.",
          ...(entry?.replacement?.[label] ? { replacement: entry.replacement[label] } : {}),
          ...(replacements.length ? { replacements } : {}),
          sources: [
            {
              title: responses.get(issue)!.title.slice(0, 200),
              url: `https://github.com/${REPO}/issues/${issue}`,
            },
            ...(entry?.additionalSources ?? []),
            ...(entry?.labelSources?.[label] ?? []),
          ],
          "x-github-runners": { labels: [label] },
        });
      }
      return { rules, notes };
    },
  };
}

export const runnerImagesImporter = createRunnerImagesImporter();
